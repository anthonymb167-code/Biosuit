export interface Esp32PinSpec {
  sensor: string;
  pin: string;
  purpose: string;
}

export const ESP32_WIRING_TABLE: Esp32PinSpec[] = [
  {
    sensor: 'Analog O₂ Sensor (Gravity O₂ / Pot)',
    pin: 'GPIO 34 (ADC1)',
    purpose: 'Measures partial pressure of O₂ (0.0V–3.3V mapped to 0–25 kPa)',
  },
  {
    sensor: 'Analog Strain / Pressure Gauge',
    pin: 'GPIO 35 (ADC1)',
    purpose: 'Measures Mechanical Counter-Pressure (MCP) weave tension (N)',
  },
  {
    sensor: 'NTC Thermistor / TMP36',
    pin: 'GPIO 32 (ADC1)',
    purpose: 'Measures simulated suit skin temperature (°C)',
  },
  {
    sensor: 'I2C CO₂ Sensor (SCD40 / CCS811)',
    pin: 'GPIO 21 (SDA) / GPIO 22 (SCL)',
    purpose: 'Measures CO₂ concentration in ppm',
  },
  {
    sensor: 'O₂ Overdrive Relay / LED',
    pin: 'GPIO 26 (Output)',
    purpose: 'Engages high-output bioreactor LEDs / O₂ valve on AI command',
  },
  {
    sensor: 'Thermal Cooling Pump / Fan',
    pin: 'GPIO 27 (Output)',
    purpose: 'Engages liquid cooling loop on AI command',
  },
];

export const ESP32_DUAL_MODE_SKETCH = `#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>

const char* WIFI_SSID = "YOUR_WIFI_SSID";
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";
const char* INGEST_URL = "https://YOUR_APP_URL/api/physical-hardware/ingest";
const char* DEVICE_INGEST_KEY = "biosuit-benchtop-dev";
const bool ENABLE_WIFI_STREAM = false; // Set true for untethered Wi-Fi POST

const int PIN_O2_ADC = 34;
const int PIN_TENSION_ADC = 35;
const int PIN_TEMP_ADC = 32;
const int PIN_ACTUATOR_O2 = 26;
const int PIN_ACTUATOR_COOL = 27;
const int PIN_STATUS_LED = 2;

const char* DEVICE_ID = "ESP32-BIOSUIT-HW1";
const unsigned long SAMPLE_INTERVAL_MS = 1000;
unsigned long lastSampleMs = 0;
unsigned long lastWifiCheckMs = 0;
unsigned long sequenceNumber = 0;
String serialCommandBuffer = "";
String activeFaultBanner = "";

bool o2OverdriveActive = false;
bool coolingBoostActive = false;
const bool USE_PHYSICAL_ADC_PINS = false;

void processIncomingCommand(String cmd) {
  cmd.trim();
  if (cmd.length() == 0) return;

  if (cmd == "OVERDRIVE_O2") {
    o2OverdriveActive = true;
    digitalWrite(PIN_ACTUATOR_O2, HIGH);
    activeFaultBanner = "AI COMMAND: O2 Overdrive Engaged";
  } else if (cmd == "COOLING_BOOST") {
    coolingBoostActive = true;
    digitalWrite(PIN_ACTUATOR_COOL, HIGH);
    activeFaultBanner = "AI COMMAND: Thermal Cooling Boost";
  } else if (cmd == "NOMINAL" || cmd == "RESET") {
    o2OverdriveActive = false;
    coolingBoostActive = false;
    digitalWrite(PIN_ACTUATOR_O2, LOW);
    digitalWrite(PIN_ACTUATOR_COOL, LOW);
    activeFaultBanner = "";
  }
}

void pollSerialCommands() {
  while (Serial.available() > 0) {
    char incomingChar = (char)Serial.read();
    if (incomingChar == '\\n') {
      processIncomingCommand(serialCommandBuffer);
      serialCommandBuffer = "";
    } else {
      serialCommandBuffer += incomingChar;
    }
  }
}

void connectWiFi() {
  if (!ENABLE_WIFI_STREAM || WiFi.status() == WL_CONNECTED) return;
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 20) {
    delay(250);
    digitalWrite(PIN_STATUS_LED, !digitalRead(PIN_STATUS_LED));
    attempts++;
  }
  digitalWrite(PIN_STATUS_LED, WiFi.status() == WL_CONNECTED ? HIGH : LOW);
}

void postTelemetryToCloud(const String& jsonPayload) {
  if (!ENABLE_WIFI_STREAM || WiFi.status() != WL_CONNECTED) return;
  WiFiClientSecure client;
  client.setInsecure();
  HTTPClient http;
  if (http.begin(client, INGEST_URL)) {
    http.setTimeout(1500);
    http.addHeader("Content-Type", "application/json");
    http.addHeader("x-device-key", DEVICE_INGEST_KEY);
    int code = http.POST(jsonPayload);
    if (code == 202 || code == 200) {
      String body = http.getString();
      if (body.indexOf("OVERDRIVE_O2") >= 0) processIncomingCommand("OVERDRIVE_O2");
      else if (body.indexOf("COOLING_BOOST") >= 0) processIncomingCommand("COOLING_BOOST");
      else if (body.indexOf("NOMINAL") >= 0) processIncomingCommand("NOMINAL");
    }
    http.end();
  }
}

void setup() {
  Serial.begin(115200);
  while (!Serial) { delay(10); }
  pinMode(PIN_O2_ADC, INPUT);
  pinMode(PIN_TENSION_ADC, INPUT);
  pinMode(PIN_TEMP_ADC, INPUT);
  pinMode(PIN_ACTUATOR_O2, OUTPUT);
  pinMode(PIN_ACTUATOR_COOL, OUTPUT);
  pinMode(PIN_STATUS_LED, OUTPUT);
  analogReadResolution(12);
  if (ENABLE_WIFI_STREAM) connectWiFi();
}

void emitTelemetryPacket() {
  sequenceNumber++;
  float o2Kpa = 21.30;
  int co2Ppm = 420;
  float skinTempC = 34.05;
  float mcpTensionN = 145.0;
  int lux = o2OverdriveActive ? 18500 : 12200;

  if (USE_PHYSICAL_ADC_PINS) {
    o2Kpa = (analogRead(PIN_O2_ADC) / 4095.0) * 25.0;
    mcpTensionN = (analogRead(PIN_TENSION_ADC) / 4095.0) * 200.0;
    float voltage = (analogRead(PIN_TEMP_ADC) / 4095.0) * 3.3;
    skinTempC = (voltage - 0.5) * 100.0;
  } else {
    o2Kpa += (random(-15, 16) / 100.0) + (o2OverdriveActive ? 0.8 : 0.0);
    co2Ppm += random(-12, 15) - (o2OverdriveActive ? 45 : 0);
    skinTempC += (random(-8, 9) / 100.0) - (coolingBoostActive ? 0.6 : 0.0);
    mcpTensionN += (random(-20, 21) / 10.0);
  }

  String json = "{";
  json += "\\"deviceId\\":\\"" + String(DEVICE_ID) + "\\",";
  json += "\\"sequenceNumber\\":" + String(sequenceNumber) + ",";
  json += "\\"o2Kpa\\":" + String(o2Kpa, 2) + ",";
  json += "\\"co2Ppm\\":" + String(co2Ppm) + ",";
  json += "\\"skinTempC\\":" + String(skinTempC, 2) + ",";
  json += "\\"mcpTensionN\\":" + String(mcpTensionN, 1) + ",";
  json += "\\"lux\\":" + String(lux) + ",";
  json += activeFaultBanner.length() > 0
    ? "\\"faultBanner\\":\\"" + activeFaultBanner + "\\""
    : "\\"faultBanner\\":null";
  json += "}";

  Serial.println(json);
  postTelemetryToCloud(json);
}

void loop() {
  pollSerialCommands();
  unsigned long now = millis();
  if (ENABLE_WIFI_STREAM && (now - lastWifiCheckMs >= 15000)) {
    lastWifiCheckMs = now;
    if (WiFi.status() != WL_CONNECTED) connectWiFi();
  }
  if (now - lastSampleMs >= SAMPLE_INTERVAL_MS) {
    lastSampleMs = now;
    emitTelemetryPacket();
  }
}
`;
