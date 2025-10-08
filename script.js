var runECG = false;

let recording = false;
let confirmRecord = false;
let recordedData = [];

let previewMode = false;

let port;
let reader;
let writer;
let inputDone;
let outputDone;
let connected2Serial = false;

const ecgData = [];

const controlsDiv = document.getElementById('controls');

window.addEventListener('load', onLoad);

function onLoad() {
  document.querySelectorAll('.side-panel input[type=checkbox]').forEach(el => {
    el.addEventListener('change', function() {
      sendSerial(el.id + ":" + el.checked);
    });
  });


}
document.addEventListener("DOMContentLoaded", () => {

  document.querySelector(".openSerial-btn").addEventListener("click", () => {
    connectSerial();
  });

  document.querySelector(".run-btn").addEventListener("click", () => {
    if (previewMode) {
      alert("Please clear the chart first before running live monitoring mode!");
      return;
    }

    if (!connected2Serial) {
      alert("Please connect to the ECG device first!");
      return;
    }

    runECG = !runECG;
    sendSerial("cmdRun:" + runECG);
    document.querySelector(".run-btn").textContent = runECG ? "Pause" : "Run";

    if (recording) {
      if (runECG) {
        if (confirm("Start recording ECG data now?")) {
          confirmRecord = true;
          console.log("Recording started");
        } else {
          runECG = false;
          sendSerial("cmdRun:false");
          document.querySelector(".run-btn").textContent = "Run";
          return;
        }
      } else {
        stopRecording();
        document.querySelector(".record-btn").innerText = "Start Recording Data";
        console.log("Recording stopped");
      }
    }
  });

  
  document.querySelector(".clear-btn").addEventListener("click", () => {
    if (window.ecgChart) {
      const dataLength = window.ecgChart.data.labels.length || 100;
      window.ecgChart.data.datasets.forEach(dataset => {
        dataset.data = Array(dataLength).fill(0);
      });
      window.ecgChart.update();
      backToLiveMode();
      // console.log("Chart cleared and ready for new data");
    }
  });

  document.querySelector(".record-btn").addEventListener("click", () => {
    if(recording == false){
      showRecordPrompt();
    }
    else{
      showCancelRecPrompt();
    }
  });
});

async function connectSerial() {
  try {
    port = await navigator.serial.requestPort();
    await port.open({ baudRate: 115200 });

    // --- SETUP READER ---
    const decoder = new TextDecoderStream();
    inputDone = port.readable.pipeTo(decoder.writable);
    reader = decoder.readable.getReader();

    // --- SETUP WRITER ---
    const encoder = new TextEncoderStream();
    outputDone = encoder.readable.pipeTo(port.writable);
    writer = encoder.writable.getWriter();
    const info = port.getInfo();
    document.getElementById("openSerialbtn").innerText = `Connected Via (VID: ${info.usbVendorId?.toString(16)}, PID: ${info.usbProductId?.toString(16)})`;
    console.log("✅ Serial connected");
    connected2Serial = true;

    readLoop();

  } catch (err) {
    console.error("Serial connect error:", err);
    alert("Serial connect error:" + err)
  }
}

async function readLoop() {
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        buffer += value;
        let lines = buffer.split('\n');
        buffer = lines.pop();
        for (let line of lines) {
          line = line.trim();
          if (line) processData(line);
        }
      }
    }
  } catch (err) {
    console.error("Read error:", err);
    if(recording == true && confirmRecord == true){
      stopRecording();
    }
    runECG = false;
    document.querySelector(".run-btn").textContent = runECG ? 'Pause' : 'Run';
    document.getElementById("openSerialbtn").innerText = "Device Connection lost";
    alert("Read error:"+ err);
  }
}

async function sendSerial(data) {
  if (!writer && previewMode == false) {
    alert("Writer not ready - Please connect to serial device first!");
    return;
  }
  await writer.write(data + "\n");
  console.log("Sent:", data);
}

async function disconnectSerial() {
  if (reader) {
    await reader.cancel();
    await inputDone.catch(() => {});
    reader = null;
  }
  if (writer) {
    await writer.close();
    await outputDone;
    writer = null;
  }
  if (port) {
    await port.close();
    port = null;
  }
  console.log("🔌 Serial disconnected");
  connected2Serial = false;
}

function processData(line) {
  // console.log("Received:", line);
  
  if (line.startsWith("ECG:")) {
    const parts = line.replace("ECG:", "").split(",");
    const ecgVal = parseFloat(parts[0]);
    const bpmVal = parts[1] ? parseInt(parts[1].replace("BPM:", "")) : 0;
    
    updateChart(ecgVal);

    if(confirmRecord == true && connected2Serial == true && recording == true){
      document.getElementById("startRec").innerText = "Recording...";
      recordedData.push({
        timestamp: Date.now(),
        ecgVal,
        bpmVal
      });
    }

    if (!isNaN(bpmVal)) {
      document.getElementById("bpmValue").innerText = bpmVal;
      if (bpmVal > 150){
        document.getElementById("bpmStatus").innerText = "Critically High Heart rate";
        document.getElementById("bpmStatus").style.color = "red";
      }
      else if(bpmVal > 120){
        document.getElementById("bpmStatus").innerText = "High Heart rate";
        document.getElementById("bpmStatus").style.color = "orange";
      }
      else if(bpmVal > 60){
        document.getElementById("bpmStatus").innerText = "Normal Heart rate";
        document.getElementById("bpmStatus").style.color = "green";
      }
      else if (bpmVal > 0) {
        document.getElementById("bpmStatus").innerText = "Low Heart rate";
        document.getElementById("bpmStatus").style.color = "blue";
        stopBlinking();
      } 
      else {
        document.getElementById("bpmStatus").innerText = "Idle";
        startBlinking();
      }
    }
  }
}

if (typeof Chart === 'undefined') {
  console.error("Chart.js not loaded (Chart is undefined). If you're in AP/offline mode, serve chart.min.js from SPIFFS or embed locally.");
} else {
  const BUFFER_SIZE = 100;

  let ecgBuffer = new Array(BUFFER_SIZE).fill(0);

  const ctx = document.getElementById('ecgChart').getContext('2d');
  window.ecgChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: Array.from({ length: BUFFER_SIZE }, (_, i) => i),
      datasets: [
        {
          label: 'ECG Signal',
          data: ecgBuffer,
          borderColor: '#0077b6',
          borderWidth: 2,
          fill: false,
          tension: 0.2,
          pointRadius: 0,
          yAxisID: 'y'
        },
        {
          label: 'BPM',
          data: [],
          borderColor: 'rgba(255, 99, 132, 1)',
          borderWidth: 2,
          fill: false,
          tension: 0.8,
          pointRadius: 0,
          yAxisID: 'bpmAxis'
        }
      ]
    },
    options: {
      responsive: true,
      animation: false,
      plugins: {
        legend: { display: false },
        zoom: {
          zoom: {
            wheel: { enabled: false },
            pinch: { enabled: false },
            mode: 'x'
          },
          pan: { enabled: false, mode: 'x' }
        }
      },
      scales: {
        x: { display: false },
        y: {
          min: 0,
          max: 4095,
          title: { display: true, text: 'ECG Value' }
        },
        bpmAxis: {
          position: 'right',
          title: { display: true, text: 'BPM' },
          grid: { drawOnChartArea: false },
          min: 0,
          max: 200
        }
      }
    }
  });
}

function updateChart(ecgValue) {
  const chart = window.ecgChart;
  let data = chart.data.datasets[0].data;
  if(!previewMode){
    if (data.length >= 100) {
      data.shift();
    }
    data.push(ecgValue);

    chart.update("none");
  }
}

let blinkInterval = null;
let isBlinking = false;

function startBlinking() {
  if (isBlinking) return;
  isBlinking = true;

  blinkInterval = setInterval(() => {
    let el = document.getElementById("bpmStatus");
    el.style.color = (el.style.color === "red") ? "white" : "red";
  }, 500);
}

function stopBlinking() {
  if (!isBlinking) return;
  isBlinking = false;

  clearInterval(blinkInterval);
  blinkInterval = null;
}

function showRecordPrompt() {
  document.getElementById('recordModal').style.display = 'flex';
}

function showCancelRecPrompt() {
  document.getElementById('cancelRecModal').style.display = 'flex';
}

document.getElementById('confirmRecord').onclick = function() {
  document.getElementById('recordModal').style.display = 'none';
  recording = true;
  document.getElementById('startRec').innerText = "Cancel Recording";
};

document.getElementById('confirmCancelRecord').onclick = function() {
  document.getElementById('cancelRecModal').style.display = 'none';
  stopRecording();
  document.getElementById('startRec').innerText = "Start Recording ECG";
};

document.getElementById('cancelRecord').onclick = function() {
  document.getElementById('recordModal').style.display = 'none';
};

document.getElementById('cancelCancelRecord').onclick = function() {
  document.getElementById('cancelRecModal').style.display = 'none';
};

function stopRecording() {
  recording = false;
  confirmRecord = false;
  console.log("Recording stopped.");
  saveToCSV();
}

function saveToCSV() {
  if (recordedData.length === 0) {
    alert("No data recorded!");
    return;
  }

  let csv = "Timestamp,ECG,BPM\n";
  recordedData.forEach(d => {
    csv += `${new Date(d.timestamp).toISOString()},${d.ecgVal},${d.bpmVal}\n`;
  });

  const blob = new Blob([csv], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `ecg_record_${Date.now()}.csv`;
  a.click();
}

function loadCSV(file) { 
  stopBlinking();
  window.ecgChart.options.scales.x.display = true;

  const reader = new FileReader();
  reader.onload = (e) => {
    const lines = e.target.result.trim().split('\n').slice(1);
    const parsed = lines.map(line => {
      const [timestamp, ecg, bpm] = line.split(',');
      return { 
        t: new Date(timestamp), 
        ecg: parseFloat(ecg), 
        bpm: parseFloat(bpm) 
      };
    });

    previewMode = true;

    window.ecgChart.data = {
      labels: parsed.map(d => d.t),
      datasets: [
        {
          label: 'ECG Signal',
          data: parsed.map(d => ({ x: d.t, y: d.ecg })),
          borderColor: '#0077b6',
          borderWidth: 2,
          fill: false,
          tension: 0.2,
          pointRadius: 0
        },
        {
          label: 'BPM',
          data: parsed.map(d => ({ x: d.t, y: d.bpm })),
          borderColor: '#ff4d4d',
          borderWidth: 2,
          fill: false,
          tension: 0.2,
          pointRadius: 0,
          yAxisID: 'y1'
        }
      ]
    };

    window.ecgChart.options.scales = {
      x: {
        type: 'time',
        time: {
          unit: 'second',
          tooltipFormat: 'HH:mm:ss'
        }
      },
      y: {
        title: { display: true, text: 'ECG (ADC)' },
        min: 0,
        max: 4095
      },
      y1: {
        position: 'right',
        title: { display: true, text: 'BPM' },
        grid: { drawOnChartArea: false }
      }
    };

    const bpmValues = parsed.map(d => d.bpm).filter(v => v > 0);
    if (bpmValues.length > 0) {
      const avgBpm = bpmValues.reduce((a, b) => a + b, 0) / bpmValues.length;
      document.getElementById("bpmValue").innerText = avgBpm.toFixed(1);
      document.getElementById("bpmStatus").innerText = "Average BPM From Recorded Data";
    } else {
      document.getElementById("bpmValue").innerText = "--";
      document.getElementById("bpmStatus").innerText = "No BPM data found";
    }

    window.ecgChart.options.plugins.zoom.zoom.wheel.enabled = true;
    window.ecgChart.options.plugins.zoom.pan.enabled = true;
    controlsDiv.style.display = 'block';

    window.ecgChart.update();
  };
  reader.readAsText(file);
}

document.getElementById('fileInput').addEventListener('change', function(event) {
  const file = event.target.files[0];
  const dataLength = 100;

  window.ecgChart.data.labels = Array(dataLength).fill('');

  window.ecgChart.data.datasets.forEach(dataset => {
    dataset.data = Array(dataLength).fill(0);
  });

  if (!file) {
    alert('No file selected!');
    return;
  }

  loadCSV(file);

  event.target.value = '';
});

function preopenfile(){
  if(runECG == true){
    alert("Please stop ECG first!");
  }
  else{
    document.getElementById('fileInput').click();
  }
}

function backToLiveMode() {
  stopBlinking();
  const dataLength = 100;

  controlsDiv.style.display = 'none';
  if (!window.ecgChart) {
    console.error("Chart not found.");
    return;
  }

  window.ecgChart.data.datasets = window.ecgChart.data.datasets.filter(ds => ds.label === 'ECG Signal');

  if (window.ecgChart.data.datasets.length === 0) {
    window.ecgChart.data.datasets.push({
      label: 'ECG Signal',
      data: Array(dataLength).fill(0),
      borderColor: '#0077b6',
      borderWidth: 2,
      fill: false,
      tension: 0.2,
      pointRadius: 0
    });
  } else {
    window.ecgChart.data.datasets[0].data = Array(dataLength).fill(0);
  }

  window.ecgChart.data.labels = Array.from({ length: dataLength }, (_, i) => i);

  window.ecgChart.options.scales.x.display = false;
  window.ecgChart.options.plugins.zoom.zoom.wheel.enabled = false;
  window.ecgChart.options.plugins.zoom.pan.enabled = false;
  window.ecgChart.resetZoom();

  controlsDiv.style.display = 'none';

  document.getElementById("bpmValue").innerText = "--";
  document.getElementById("bpmStatus").innerText = "Live Monitoring Mode";

  window.ecgChart.update();

  previewMode = false;
  ecgBuffer = Array(dataLength).fill(0);
}

document.getElementById('toggleECG').addEventListener('change', function() {
  ecgChart.data.datasets[0].hidden = !this.checked;
  ecgChart.update();
});

document.getElementById('toggleBPM').addEventListener('change', function() {
  ecgChart.data.datasets[1].hidden = !this.checked;
  ecgChart.update();
});