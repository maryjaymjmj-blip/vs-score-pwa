#!/usr/bin/env node
/*
 * Offline V/S‑Score calculator launcher
 *
 * This script writes a self‑contained HTML file with the V/S‑Score calculator
 * to the system temporary directory and opens it in the user's default web
 * browser. The calculator performs all computations in the browser and
 * therefore functions completely offline once the page is opened. No data
 * leaves the local machine.
 *
 * To compile this script into a Windows executable use the `pkg` tool:
 *     npx pkg -t node16-win-x64 vs_score_offline.js
 * The resulting `.exe` will run on Windows without requiring Node.js.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { exec } = require('child_process');

// Define the HTML content of the calculator. It includes the UI, scoring
// logic and probability calculation based on the logistic model described
// by the user: p = 1 / (1 + exp(-(-5.28 + 0.42 * TotalPoints))).
const htmlContent = `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>V/S‑Score — офлайн калькулятор</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 0; padding: 20px; background: #f5f6fa; }
  .container { max-width: 800px; margin: 0 auto; background: #fff; padding: 24px; border-radius: 8px; box-shadow: 0 2px 8px rgba(0,0,0,0.05); }
  h1 { margin-top: 0; }
  label { display: block; margin-top: 16px; font-weight: 600; }
  input[type=number], select { width: 100%; padding: 8px; margin-top: 4px; border: 1px solid #d1d5db; border-radius: 6px; }
  .checkbox-group { display: flex; align-items: center; margin-top: 12px; }
  .checkbox-group label { margin-left: 8px; font-weight: normal; }
  .button { display: inline-block; margin-top: 24px; padding: 10px 20px; background-color: #2563eb; color: #fff; border: none; border-radius: 6px; cursor: pointer; font-size: 16px; }
  .button:hover { background-color: #1d4ed8; }
  .results { margin-top: 24px; padding: 16px; border: 1px solid #e5e7eb; border-radius: 6px; background: #f9fafb; }
  .results h2 { margin-top: 0; }
  .small { font-size: 12px; color: #6b7280; }
</style>
</head>
<body>
<div class="container">
  <h1>Калькулятор V/S‑Score</h1>
  <form id="form" onsubmit="return false;">
    <label for="gender">Пол:</label>
    <select id="gender">
      <option value="male">Мужчина</option>
      <option value="female">Женщина</option>
    </select>

    <div class="checkbox-group">
      <input type="checkbox" id="hf">
      <label for="hf">Предстадия ХСН (Stage B)</label>
    </div>
    <div class="checkbox-group">
      <input type="checkbox" id="ckd">
      <label for="ckd">ХБП (СКФ &lt; 60)</label>
    </div>
    <div class="checkbox-group">
      <input type="checkbox" id="dm">
      <label for="dm">Сахарный диабет 2 типа</label>
    </div>
    <div class="checkbox-group">
      <input type="checkbox" id="obese">
      <label for="obese">Ожирение (ИМТ ≥ 30)</label>
    </div>

    <label for="lvmi">ИММЛЖ (г/м²):</label>
    <input type="number" id="lvmi" step="0.1" min="0">

    <label for="ea">E/A:</label>
    <input type="number" id="ea" step="0.01" min="0">

    <label for="ntp">NT‑proBNP (пг/мл):</label>
    <input type="number" id="ntp" step="1" min="0">

    <label for="eq5d">EQ‑5D:</label>
    <input type="number" id="eq5d" step="0.01" min="0" max="1">

    <label for="hypertime">Индекс времени гипертензии (%):</label>
    <input type="number" id="hypertime" step="1" min="0" max="100">

    <label for="sbp">САД (мм рт. ст.):</label>
    <input type="number" id="sbp" step="1" min="0">

    <label for="dbp">ДАД (мм рт. ст.):</label>
    <input type="number" id="dbp" step="1" min="0">

    <label for="pp">Пульсовое давление (мм рт. ст.):</label>
    <input type="number" id="pp" step="1" min="0">

    <button type="button" id="calc" class="button">Рассчитать</button>
  </form>

  <div id="results" class="results" style="display:none;"></div>
</div>

<script>
// Функции для присвоения баллов на основе введённых значений
function classifyLVMI(value, gender) {
  if (value === '' || value === null) return 0;
  var v = parseFloat(value);
  if (gender === 'male') {
    if (v < 115) return 0;
    if (v <= 129) return 2;
    return 4;
  } else {
    // female
    if (v < 95) return 0;
    if (v <= 109) return 2;
    return 4;
  }
}
function classifyEA(value) {
  if (value === '' || value === null) return 0;
  var v = parseFloat(value);
  if (v >= 0.8) return 0;
  if (v >= 0.6) return 1;
  return 2;
}
function classifyNTp(value) {
  if (value === '' || value === null) return 0;
  var v = parseFloat(value);
  if (v < 125) return 0;
  if (v <= 300) return 1;
  return 3;
}
function classifyEQ(value) {
  if (value === '' || value === null) return 0;
  var v = parseFloat(value);
  return v >= 0.7 ? 0 : 1;
}
function classifyHypertensionTime(value) {
  if (value === '' || value === null) return 0;
  var v = parseFloat(value);
  if (v <= 30) return 0;
  if (v <= 60) return 1;
  return 2;
}
function classifySBP(value) {
  if (value === '' || value === null) return 0;
  var v = parseFloat(value);
  if (v < 140) return 0;
  if (v <= 159) return 1;
  return 2;
}
function classifyDBP(value) {
  if (value === '' || value === null) return 0;
  var v = parseFloat(value);
  if (v < 90) return 0;
  if (v <= 99) return 1;
  return 2;
}
function classifyPP(value) {
  if (value === '' || value === null) return 0;
  var v = parseFloat(value);
  if (v < 60) return 0;
  if (v <= 69) return 1;
  return 2;
}
function classifyCKD(checked) {
  // CKD present → -3, absent → +3
  return checked ? -3 : 3;
}
function classifyHF(checked) {
  // Предстадия ХСН (Stage B) → +10, иначе 0
  return checked ? 10 : 0;
}
function classifyDM(checked) {
  return checked ? 2 : 0;
}
function classifyObesity(checked) {
  return checked ? 3 : 0;
}
// Автозаполнение пульсового давления при изменении САД/ДАД
function updatePulsePressure() {
  var sbpVal = parseFloat(document.getElementById('sbp').value);
  var dbpVal = parseFloat(document.getElementById('dbp').value);
  var ppEl = document.getElementById('pp');
  if (!isNaN(sbpVal) && !isNaN(dbpVal)) {
    ppEl.value = (sbpVal - dbpVal).toFixed(0);
  }
}
document.getElementById('sbp').addEventListener('input', updatePulsePressure);
document.getElementById('dbp').addEventListener('input', updatePulsePressure);

// Расчёт при нажатии кнопки
document.getElementById('calc').addEventListener('click', function() {
  var gender = document.getElementById('gender').value;
  var hf = document.getElementById('hf').checked;
  var ckd = document.getElementById('ckd').checked;
  var dm = document.getElementById('dm').checked;
  var obese = document.getElementById('obese').checked;
  var lvmi = document.getElementById('lvmi').value;
  var ea = document.getElementById('ea').value;
  var ntp = document.getElementById('ntp').value;
  var eq5d = document.getElementById('eq5d').value;
  var hypertime = document.getElementById('hypertime').value;
  var sbp = document.getElementById('sbp').value;
  var dbp = document.getElementById('dbp').value;
  var pp = document.getElementById('pp').value;
  var total = 0;
  total += classifyHF(hf);
  total += classifyLVMI(lvmi, gender);
  total += classifyEA(ea);
  total += classifyNTp(ntp);
  total += classifyEQ(eq5d);
  total += classifyObesity(obese);
  total += classifyDM(dm);
  total += classifyCKD(ckd);
  total += classifySBP(sbp);
  total += classifyDBP(dbp);
  total += classifyPP(pp);
  total += classifyHypertensionTime(hypertime);
  // Логистическая модель вероятности ответа
  var z = -5.28 + 0.42 * total;
  var prob = 1 / (1 + Math.exp(-z));
  var pct = (prob * 100).toFixed(1);
  var category;
  if (total > 15) {
    category = 'Высокая вероятность ответа (>75%)';
  } else if (total >= 12) {
    category = 'Промежуточная вероятность (~50–75%)';
  } else {
    category = 'Низкая вероятность (<50%)';
  }
  var resultsEl = document.getElementById('results');
  resultsEl.style.display = 'block';
  resultsEl.innerHTML = '<h2>Результаты</h2>' +
    '<p><strong>Суммарный балл:</strong> ' + total + '</p>' +
    '<p><strong>Вероятность ответа:</strong> ' + pct + '%</p>' +
    '<p><strong>Категория:</strong> ' + category + '</p>' +
    '<p class="small">Модель: p = 1 / (1 + exp(-(-5.28 + 0.42×TotalPoints)))</p>';
});
</script>
</body>
</html>`;

// Write the HTML file to a temporary location. Using the system temp directory
// ensures we have write permissions without polluting the working folder.
const tmpDir = os.tmpdir();
const filePath = path.join(tmpDir, 'vs_score_offline.html');
try {
  fs.writeFileSync(filePath, htmlContent, { encoding: 'utf8' });
} catch (err) {
  console.error('Ошибка записи HTML файла:', err);
  process.exit(1);
}

// Platform‑specific command to open the HTML file in the default browser.
let openCmd;
if (process.platform === 'win32') {
  // Windows: use "start" via cmd.exe. Surround the path with quotes in case
  // it contains spaces. The empty title argument ("") prevents Windows from
  // treating the path as the window title.
  openCmd = `cmd /c start "" "${filePath}"`;
} else if (process.platform === 'darwin') {
  // macOS: use the "open" command
  openCmd = `open "${filePath}"`;
} else {
  // Linux and others: try xdg-open
  openCmd = `xdg-open "${filePath}"`;
}

exec(openCmd, (error) => {
  if (error) {
    console.error('Не удалось автоматически открыть браузер. Откройте файл вручную:', filePath);
  }
});

// Print a message so the user knows the program executed. Since the UI is in
// the browser, we don't need to keep the Node process alive. Exiting here
// will not close the browser window or the calculator.
console.log('Файл калькулятора создан по пути:', filePath);
console.log('Калькулятор V/S‑Score должен открыться в вашем браузере.');