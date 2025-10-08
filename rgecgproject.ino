#include <WiFi.h>
#include <AsyncTCP.h>
#include <ESPAsyncWebServer.h>
#include <LittleFS.h>
#include "esp_wifi.h"

// Replace with your network credentials
const char* ssid = "11121_KMITL_2.4G";
const char* password = "87998997";

// GPIO pins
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

// Web server & WebSocket
AsyncWebServer server(80);
AsyncWebSocket ws("/ws");

// Handle WebSocket events
void onWsEvent(AsyncWebSocket *server, AsyncWebSocketClient *client,
               AwsEventType type, void *arg, uint8_t *data, size_t len) {
  if (type == WS_EVT_CONNECT) {
    Serial.printf("WS Client #%u connected\n", client->id());
  } 
  else if (type == WS_EVT_DISCONNECT) {
    Serial.printf("WS Client #%u disconnected\n", client->id());
  } 
  else if (type == WS_EVT_DATA) {
    String msg = "";
    for (size_t i = 0; i < len; i++) msg += (char)data[i];
    Serial.println("WS Message: " + msg);

    if (msg.indexOf("\"type\":\"run\"") >= 0) {
      runECG = (msg.indexOf("\"value\":true") >= 0);
      Serial.printf("Run command: %s\n", runECG ? "true" : "false");
      // do something
    }
    else if (msg.indexOf("\"type\":\"control\"") >= 0) {
      if (msg.indexOf("\"id\":\"buzzer\"") >= 0) {
        enableBuzzer = (msg.indexOf("\"value\":true") >= 0);
        Serial.printf("Buzzer set to %s\n", enableBuzzer ? "ON" : "OFF");
      }
    }
  }
}

void setup() {
  Serial.begin(115200);

  pinMode(leadLOp, INPUT);
  pinMode(leadLOn, INPUT);

  pinMode(2, OUTPUT);   // buzzer LED
  digitalWrite(2, LOW);

  

  // WiFi Access Point
  // WiFi.softAP(ssid, password);
  // IPAddress IP = WiFi.softAPIP();
  // Serial.print("Access Point IP address: ");
  // Serial.println(IP);

  /*esp_wifi_set_ps(WIFI_PS_NONE);

  WiFi.begin(ssid, password);
  while (WiFi.status() != WL_CONNECTED) {
    delay(1000);
    Serial.println("Connecting to WiFi..");
  }
  Serial.println(WiFi.localIP());

  // Init LittleFS
  if(!LittleFS.begin()){
    Serial.println("LittleFS Mount Failed");
    return;
  }

  // WebSocket
  ws.onEvent(onWsEvent);
  server.addHandler(&ws);

  // Serve files from LittleFS
  server.serveStatic("/", LittleFS, "/").setDefaultFile("index.html");

  // Start server
  server.begin();*/
}

void loop() {
  // ws.cleanupClients();
  
  if (Serial.available()) {
    String msg = Serial.readStringUntil('\n');
    msg.trim();

    // Check prefix
    if (msg.startsWith("cmdRun:")) {
      String cmd = msg.substring(7);  // Extract after "CMD:"
      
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
    // if((digitalRead(leadLOp) == 0)||(digitalRead(leadLOn) == 0)){
    //   if(isSendLead == false){
    //     String json = "{\"leads\":\"Leads Disconnected\"}";
    //     ws.textAll(json);
    //     isSendLead == true;
    //   }
    // }
    // else{
      int ecgValue = analogRead(ecgoutpin);
      baseline = baseline + alpha * (ecgValue - baseline);

      // subtract baseline (acts like high-pass)
      float detrended = ecgValue - baseline;

      // smooth result
      filteredECG = alpha * ecgValue + (1 - alpha) * filteredECG;

      currentTime = millis();

      if (millis() - lastSend > 20) {
        lastSend = millis();
        
        // String json = "{\"ecg\":" + String(ecgValueTruncate) + ",\"bpm\":" + String(bpm) + ",\"leads\":\"Leads Connected\"}";
        Serial.print("ECG:");
        Serial.print(filteredECG);
        Serial.print(",BPM:");
        Serial.println(bpm);
        // ws.textAll(json);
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
    // }
  }
}