const int leadLOp = 2;
const int leadLOn = 3;
const int ecgoutpin = 0;   // ADC input pin for ECG

const unsigned long MIN_INTERVAL = 300; // ms, about 200 BPM max

const int THRESHOLD = 3500;  // Adjust based on your ECG signal
unsigned long lastBeatTime = 0;
unsigned long currentTime = 0;
int bpm = 0;

bool enableBuzzer = false;
bool runECG = false;

bool isSendLead = false;

unsigned long lastSend = 0;

float alpha = 0.2;   // smoothing factor
float baseline = 0;  // baseline drift correction
static float filteredECG = 0;

void setup() {
  Serial.begin(115200);

  pinMode(leadLOp, INPUT);
  pinMode(leadLOn, INPUT);

  pinMode(2, OUTPUT);
  digitalWrite(2, LOW);
}

void loop() {
  if (Serial.available()) {
    String msg = Serial.readStringUntil('\n');
    msg.trim();

    // Check prefix
    if (msg.startsWith("cmdRun:")) {
      String cmd = msg.substring(7);
      
      if (cmd == "true") {
        runECG = true;
      } 
      else if (cmd == "false") {
        runECG = false;
      }
    }

    else if (msg.startsWith("buzzer:")) {
      String cmd = msg.substring(7); 

      if(cmd == "true"){
        enableBuzzer = true;
      }
      if(cmd == "false"){
        enableBuzzer = false;
      }
    }
  }

  if(runECG == true){
    int ecgValue = analogRead(ecgoutpin);
    baseline = baseline + alpha * (ecgValue - baseline);

    // subtract baseline (acts like high-pass)
    float detrended = ecgValue - baseline;

    // smooth result
    filteredECG = alpha * ecgValue + (1 - alpha) * filteredECG;

    currentTime = millis();

    if (millis() - lastSend > 20) {
      lastSend = millis();
      
      Serial.print("ECG:");
      Serial.print(filteredECG);
      Serial.print(",BPM:");
      Serial.println(bpm);
    }

    static bool isAboveThreshold = false;
    if (filteredECG > THRESHOLD && !isAboveThreshold) {
      isAboveThreshold = true;
      if(enableBuzzer == true){
        tone(4, 1000, 35);
      }
      unsigned long interval = currentTime - lastBeatTime;

      if (interval > MIN_INTERVAL) {   // only count if plausible
        lastBeatTime = currentTime;
        bpm = 60000 / interval;  // BPM calculation
      }
    } 
    else if (filteredECG < THRESHOLD) {
      isAboveThreshold = false;
    }
    
    const unsigned long BPM_TIMEOUT = 2000; // 2 seconds (≈ 30 BPM lower limit)

    if (millis() - lastBeatTime > BPM_TIMEOUT) {
      bpm = 0; // no recent peaks detected
      
    }
    if (bpm == 0 && enableBuzzer == true){
      tone(4, 1000, 3);
    }
    isSendLead == false;
  }
}
