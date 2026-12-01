// Store the pin connected to the joystick's horizontal axis.
const int xPin = A0;

// Store the pin connected to the joystick's vertical axis.
const int yPin = A1;

// Store the pin connected to the joystick button.
const int buttonPin = 2;

// Store the PWM pin connected to the LED.
const int ledPin = 5;

// Start with the LED off.
int brightness = 0;

// Store when the previous sensor readings were sent.
unsigned long lastSend = 0;

// Run the initial setup once.
void setup() {
  // Start serial communication at the same speed as the webpage.
  Serial.begin(9600);

  // Use the internal pull-up resistor for the joystick button.
  pinMode(buttonPin, INPUT_PULLUP);

  // Set the LED pin as an output.
  pinMode(ledPin, OUTPUT);

  // Keep the LED off at startup.
  analogWrite(ledPin, brightness);
}

// Repeat the communication tasks.
void loop() {
  // Read all brightness commands waiting from the webpage.
  while (Serial.available() > 0) {
    // Read one byte with a value from 0 to 255.
    brightness = Serial.read();

    // Apply the received brightness to the LED.
    analogWrite(ledPin, brightness);
  }

  // Send sensor readings every 50 milliseconds.
  if (millis() - lastSend >= 50) {
    // Record the time of this transmission.
    lastSend = millis();

    // Send the horizontal joystick reading.
    Serial.print(analogRead(xPin));

    // Separate the values with a comma.
    Serial.print(",");

    // Send the vertical joystick reading.
    Serial.print(analogRead(yPin));

    // Separate the values with a comma.
    Serial.print(",");

    // Send the joystick button state.
    Serial.print(digitalRead(buttonPin));

    // Separate the values with a comma.
    Serial.print(",");

    // Send the LED brightness and finish the line.
    Serial.println(brightness);
  }
}