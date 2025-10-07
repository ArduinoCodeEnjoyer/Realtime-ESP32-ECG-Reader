// Globals
  // var gateway = `ws://${window.location.hostname}/ws`;
  // var websocket = null;
  var runECG = false; // explicitly declare this so "runECG" won't be undefined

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
    // initWebSocket();

    // Attach listeners to the checkboxes (works even if inline onchange exists)
    document.querySelectorAll('.side-panel input[type=checkbox]').forEach(el => {
      // Remove inline attribute if present (optional)
      // el.removeAttribute('onchange');

      // Add robust event listener
      el.addEventListener('change', function() {
        sendSerial(el.id + ":" + el.checked);
      });
    });

    
    // Also expose functions on window so inline handlers still work:
    // window.toggleCheckbox = function(el) {
    //   sendControl(el.id, el.checked);
    // };
    // window.toggleRun = function() {
    //   runECG = !runECG;
    //   sendRun(runECG);
    //   if (runBtn) runBtn.textContent = runECG ? 'Pause' : 'Run';
    // };
  }
  document.addEventListener("DOMContentLoaded", () => {
    // Attach run button listener (in case onclick inline fails)

    document.querySelector(".openSerial-btn").addEventListener("click", () => {
      connectSerial();
    });

    document.querySelector(".run-btn").addEventListener("click", () => {
      
      if(previewMode == true){
        alert("Please clear the chart first!");
      }
      else{
        runECG = !runECG;
        // sendRun(runECG);
        sendSerial("cmdRun:" + runECG);

        if(runECG == true && recording == true){
          confirmRecord = true;
        }
        else if(runECG == false && recording == true){
          stopRecording();
          document.querySelector(".record-btn").innerText = "Start Recording Data";
        }
        if(connected2Serial == true){
          document.querySelector(".run-btn").textContent = runECG ? 'Pause' : 'Run';
        }
      }       
    });
    
    document.querySelector(".clear-btn").addEventListener("click", () => {
      if (window.ecgChart) {
        const dataLength = window.ecgChart.data.labels.length || 150; // preserve label count
        window.ecgChart.data.datasets.forEach(dataset => {
          dataset.data = Array(dataLength).fill(0); // reset to zeros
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

  /*function initWebSocket() {
    console.log("Opening WebSocket:", gateway);
    websocket = new WebSocket(gateway);
    websocket.onopen  = () => console.log("WebSocket open");
    websocket.onclose = () => { console.log("WebSocket closed, retrying in 2s"); setTimeout(initWebSocket, 2000); };
    websocket.onmessage = (event) => handleMessage(event);
    websocket.onerror = (ev) => console.error('WebSocket error', ev);
  }

  function handleMessage(event) {
    try {
      const data = JSON.parse(event.data);
      if (data.type === "ecg") {
        if (runECG && typeof ecgChart !== 'undefined') {
          ecgChart.data.datasets[0].data.push(data.value);
          ecgChart.data.datasets[0].data.shift();
          ecgChart.update();
        }
      } else if (data.type === "state") {
        // optional: update UI checkboxes from ESP state
        const el = document.getElementById(data.id);
        if (el) el.checked = !!data.value;
      }
    } catch (e) {
      console.warn("Failed to parse WS message:", event.data, e);
    }
  }

  // Helpers to send commands
  function sendControl(id, value) {
    const msg = { type: "control", id: id, value: !!value };
    if (websocket && websocket.readyState === 1) websocket.send(JSON.stringify(msg));
    else console.warn("WebSocket not ready, cannot send control:", msg);
  }
  function sendRun(value) {
    const msg = { type: "run", value: !!value };
    if (websocket && websocket.readyState === 1) websocket.send(JSON.stringify(msg));
    else console.warn("WebSocket not ready, cannot send run:", msg);
  }*/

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
      // Example: "ECG:2048,BPM:75"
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

    // rolling buffer for ECG values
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
            data: [], // initially empty until preview mode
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
              wheel: { enabled: false }, // off in live mode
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
      // keep buffer size fixed at 150 points
      if (data.length >= 100) {
        data.shift();  // remove first (oldest) point
      }
      data.push(ecgValue); // add new point at the end

      chart.update("none"); // update instantly without animations
    }
  }

  let blinkInterval = null;
  let isBlinking = false;

  function startBlinking() {
    if (isBlinking) return; // already blinking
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

    // reset state
    // document.getElementById("bpmStatus").style.color = "white";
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
    const dataLength = 150; // or any reasonable live buffer size

    // Reset labels to a fixed length or empty initially
    window.ecgChart.data.labels = Array(dataLength).fill('');

    // Reset data to zeros or empty values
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

  // function backToLiveMode() {
  //   previewMode = false;

  //   const dataLength = 150; // or any reasonable live buffer size

  //   // Reset labels to a fixed length or empty initially
  //   window.ecgChart.data.labels = Array(dataLength).fill('');

  //   // Reset data to zeros or empty values
  //   window.ecgChart.data.datasets.forEach(dataset => {
  //     dataset.data = Array(dataLength).fill(0);
  //   });
  //   // ecgChart.data.labels = [150];

  //   // Disable zoom/pan again
  //   window.ecgChart.options.plugins.zoom.zoom.wheel.enabled = false;
  //   window.ecgChart.options.plugins.zoom.pan.enabled = false;

  //   // Reset axes
  //   // ecgChart.options.scales.x = {
  //   //   // type: 'linear',  // or 'realtime' if using streaming plugin
  //   //   min: undefined,
  //   //   max: undefined,
  //   // };

  //   window.ecgChart.options.scales.x.min = undefined;
  //   window.ecgChart.options.scales.x.max = undefined;
  //   window.ecgChart.options.scales.x.display = true;
  //   window.ecgChart.update('none'); // Fast update without animation

  //   // Reset zoom plugin state if available
  //   if (window.ecgChart.resetZoom) window.ecgChart.resetZoom();
  // }
  

  function backToLiveMode() {
    stopBlinking();
    const dataLength = 100; // live buffer size

    controlsDiv.style.display = 'none';
    // Ensure chart exists
    if (!window.ecgChart) {
      console.error("Chart not found.");
      return;
    }

    // Remove BPM dataset if present
    window.ecgChart.data.datasets = window.ecgChart.data.datasets.filter(ds => ds.label === 'ECG Signal');

    // Restore ECG dataset if missing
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

    // Regenerate labels properly
    window.ecgChart.data.labels = Array.from({ length: dataLength }, (_, i) => i);

    // Reset chart options for live mode
    window.ecgChart.options.scales.x.display = false;
    window.ecgChart.options.plugins.zoom.zoom.wheel.enabled = false;
    window.ecgChart.options.plugins.zoom.pan.enabled = false;

    controlsDiv.style.display = 'none';

    // Reset BPM UI
    document.getElementById("bpmValue").innerText = "--";
    document.getElementById("bpmStatus").innerText = "Live Mode";

    // Force update
    window.ecgChart.update();

    // Reset state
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


  /*function handleMessage(event) {
    let msg = event.data.trim();  // remove hidden \r\n
    try {
      let data = JSON.parse(msg);

      if (data.ecg !== undefined) {
        updateChart(data.ecg);
      }

      if(data.leads !== undefined){
        document.getElementById("leadsStatus").innerText = data.leads;
      }

      if (data.bpm !== undefined) {
        document.getElementById("bpmValue").innerText = data.bpm;
        if (data.bpm > 150){
          document.getElementById("bpmStatus").innerText = "Critically High Heart rate";
          document.getElementById("bpmStatus").style.color = "red";
        }
        else if(data.bpm > 120){
          document.getElementById("bpmStatus").innerText = "High Heart rate";
          document.getElementById("bpmStatus").style.color = "orange";
        }
        else if(data.bpm > 60){
          document.getElementById("bpmStatus").innerText = "Normal Heart rate";
          document.getElementById("bpmStatus").style.color = "green";
        }
        else if (data.bpm > 0) {
          document.getElementById("bpmStatus").innerText = "Low Heart rate";
          document.getElementById("bpmStatus").style.color = "blue";
          stopBlinking();
        } 
        else {
          document.getElementById("bpmStatus").innerText = "Idle";
          startBlinking();
        }
      }

    } catch (e) {
      console.log("Parse failed:", msg, e);
    }
  }*/