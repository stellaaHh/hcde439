// Match the Arduino's serial speed.
const BAUD_RATE = 9600;
// Start with the joystick's expected center; adjust after hardware testing.
const JOYSTICK_CENTER = 512;
// Ignore small variations around the center.
const DEAD_ZONE = 80;
// Limit each axis to four pixels per sensor sample.
const MAX_MOVEMENT = 4;
// Require a button state to remain unchanged for this many milliseconds.
const DEBOUNCE_MS = 75;
// Report missing data and discard backlogs after a long animation pause.
const STALE_MS = 250;
// Store the serial connection wrapper.
let port;
// Keep ink separate from the temporary cursor.
let drawingLayer;
// Start the pen in the canvas center.
let penX = 320, penY = 200;
// Begin with drawing enabled.
let penDown = true;
// Begin with black ink.
let penColor = "#000000";
// Track connection transitions separately from the library's open state.
let connected = false, connecting = false, disconnecting = false;
// Track the time a selected port began opening.
let connectStarted = 0;
// Track when a valid sensor line last arrived.
let lastReading = -Infinity;
// Track the previous draw call to avoid replaying old buffered movement.
let lastFrame = 0;
// Start with the button released.
let stableButton = 1, candidateButton = 1;
// Record when a possible button change started.
let buttonChangedAt = 0;
// Store the connection button and status label.
let connectButton, connectionStatus;
// Store the shared pen-state control.
let penButton;
// Resend the LED state after the first report in case opening reset the Arduino.
let ledNeedsSync = false;

// Create the canvas, drawing layer, and HTML controls.
function setup() {
  // Create a fixed-size drawing area.
  const canvas = createCanvas(640, 400);
  // Place the canvas beside the controls.
  canvas.parent("canvas-holder");
  // Give the canvas an accessible description.
  canvas.elt.setAttribute("aria-label", "Joystick sketchpad with a circular pen cursor");
  // Create a persistent offscreen surface for ink.
  drawingLayer = createGraphics(640, 400);
  // Initialize that surface to white.
  clearDrawing();
  // Find the connection button.
  connectButton = document.getElementById("connect");
  // Find the connection status label.
  connectionStatus = document.getElementById("connection-status");
  // Find the pen-state button.
  penButton = document.getElementById("pen-toggle");
  // Connect only in response to a button click.
  connectButton.addEventListener("click", toggleConnection);
  // Erase ink when Clear is clicked.
  document.getElementById("clear").addEventListener("click", clearDrawing);
  // Use the shared pen-state function for webpage clicks.
  penButton.addEventListener("click", function () {
    // Toggle drawing and send the matching LED command.
    setPenState(!penDown);
  // Finish the pen button handler.
  });
  // Attach a handler to each pen color choice.
  document.querySelectorAll("[data-color]").forEach(function (button) {
    // Select this button's ink when clicked.
    button.addEventListener("click", function () {
      // Store the chosen color for subsequent lines.
      penColor = button.dataset.color;
      // Update every button's selected state.
      document.querySelectorAll("[data-color]").forEach(function (choice) {
        // Identify the selected button for visual and screen reader feedback.
        choice.setAttribute("aria-pressed", String(choice === button));
      // Finish updating the color choices.
      });
    // Finish this color button's click handler.
    });
  // Finish attaching color handlers.
  });
  // Disable connection if Web Serial or its extension is unavailable.
  if (!navigator.serial || typeof createSerial !== "function") {
    // Explain how to get serial support.
    showConnectionError("Serial unavailable. Use Live Server in Chrome or Edge and check the library loads.");
    // Keep drawing controls available but disable connection.
    connectButton.disabled = true;
    // Finish setup without trying to create a serial wrapper.
    return;
  }
  // Create the serial wrapper without requesting a port.
  port = createSerial();
}

// Refresh serial input and draw the persistent ink plus a temporary cursor.
function draw() {
  // Read serial samples only while the port is available.
  checkSerial();
  // Paint the saved drawing on each animation frame.
  image(drawingLayer, 0, 0);
  // Use a dark outline so the cursor is visible over white paper.
  stroke(80);
  // Draw a thin cursor outline.
  strokeWeight(1);
  // Fill the cursor with ink color when down, or white when up.
  fill(penDown ? penColor : "#ffffff");
  // Draw the cursor only on the main canvas, leaving the ink layer untouched.
  circle(penX, penY, 9);
  // Remember this frame's time for backlog handling.
  lastFrame = millis();
}

// Let the user select a port or close the current connection.
async function toggleConnection() {
  // Handle a request to disconnect an open port.
  if (connected) {
    // Stop applying samples immediately while the library closes asynchronously.
    disconnecting = true;
    // Disable the button until closing finishes.
    connectButton.disabled = true;
    // Clear any previous connection failure.
    showConnectionError("");
    // Ask the serial library to release the port.
    port.close();
    // Skip the connection path.
    return;
  }
  // Prevent duplicate picker requests.
  connecting = true;
  // Disable the button while selecting or opening a port.
  connectButton.disabled = true;
  // Clear any previous failure before retrying.
  showConnectionError("");
  // Catch picker cancellation and permission errors directly.
  try {
    // Request permission inside this click handler, never at page load.
    const selectedPort = await navigator.serial.requestPort();
    // Create a fresh wrapper so reconnecting never reuses buffered input.
    port = createSerial();
    // Record the opening time because this library's open() does not return a promise.
    connectStarted = millis();
    // Open the selected port at the firmware's baud rate.
    port.open(selectedPort, BAUD_RATE);
  // Handle a cancelled picker or blocked permission.
  } catch (error) {
    // Restore the disconnected controls with a short explanation.
    finishDisconnect(error.name === "NotFoundError" ? "Connection cancelled." : "Cannot connect. Check Arduino and serial permissions.");
  }
}

// Poll the library and consume only complete sensor lines.
function checkSerial() {
  // Skip serial work when unsupported.
  if (!port) return;
  // Check the library's current port state.
  const isOpen = port.opened();
  // Detect a newly opened port.
  if (connecting && isOpen) {
    // Mark connection setup complete.
    connecting = false;
    // Enable sensor processing.
    connected = true;
    // Reset the button to its released state.
    resetButton();
    // Wait for a new report from this connection.
    lastReading = -Infinity;
    // Enable the disconnect action.
    connectButton.disabled = false;
    // Label the button with its new action.
    connectButton.textContent = "Disconnect";
    // Hide any previous connection error.
    showConnectionError("");
    // Restore the LED again after the board finishes any automatic reset.
    ledNeedsSync = true;
    // Send the current pen state as soon as the serial port is ready.
    setPenState(penDown);
  }
  // Detect an opening failure after the port picker has finished.
  if (connecting && connectStarted > 0 && millis() - connectStarted > 5000) {
    // Explain a common cause of failure.
    finishDisconnect("Cannot open port. Close Serial Monitor/Plotter and try again.");
  }
  // Detect either a requested close or an unplugged board.
  if (connected && !isOpen) {
    // Keep the drawing and restore the Connect button.
    finishDisconnect(disconnecting ? "" : "Arduino disconnected. Reconnect to continue.");
  }
  // Do not consume movement when disconnected or closing.
  if (!connected || disconnecting) return;
  // Avoid replaying old movement after a background tab or long pause.
  if (millis() - lastFrame > STALE_MS) {
    // Discard buffered data and wait for new samples.
    port.clear();
    // Require a fresh debounce sequence after a pause.
    resetButton();
  }
  // Get the first complete newline-terminated line, or an empty string.
  let line = port.readUntil("\n");
  // Process all complete lines already in the serial buffer.
  while (line !== "") {
    // Validate the line before applying movement or button state.
    useSensorLine(line);
    // Leave incomplete trailing data in the library buffer.
    line = port.readUntil("\n");
  }

}

// Validate and apply one x,y,button,brightness report.
function useSensorLine(line) {
  // Accept exactly four unsigned integer fields, with optional surrounding whitespace.
  if (!/^\s*\d{1,4},\d{1,4},[01],\d{1,3}\s*$/.test(line)) return;
  // Convert the checked fields into numbers.
  const values = line.trim().split(",").map(Number);
  // Reject sensor or brightness values outside the firmware's ranges.
  if (values[0] > 1023 || values[1] > 1023 || values[3] > 255) return;
  // Restart button debouncing if fresh data has been interrupted.
  if (millis() - lastReading > STALE_MS) resetButton();
  // Record arrival of this valid sample.
  lastReading = millis();
  // Restore the LED after a possible board reset on connection.
  if (ledNeedsSync) {
    // Send only once after the first valid report.
    ledNeedsSync = false;
    // Apply the current state even if Arduino restarted with its LED off.
    sendPenLed();
  }
  // Process a debounced button transition before drawing this sample.
  updateButton(values[2]);
  // Remember the starting position for this line segment.
  const oldX = penX, oldY = penY;
  // Move horizontally and clamp to the visible canvas pixels.
  penX = constrain(penX + axisMovement(values[0]), 0, width - 1);
  // Move vertically using the same relative mapping.
  penY = constrain(penY + axisMovement(values[1]), 0, height - 1);
  // Add ink only when the pen is down and actually moved.
  if (penDown && (penX !== oldX || penY !== oldY)) {
    // Use the selected ink color.
    drawingLayer.stroke(penColor);
    // Use a simple two-pixel pen.
    drawingLayer.strokeWeight(2);
    // Save the new segment on the persistent layer.
    drawingLayer.line(oldX, oldY, penX, penY);
  }
}

// Convert an axis reading into movement outside the dead zone.
function axisMovement(reading) {
  // Measure deflection from the configurable center.
  const offset = reading - JOYSTICK_CENTER;
  // Leave the pen still inside the inclusive dead zone.
  if (Math.abs(offset) <= DEAD_ZONE) return 0;
  // Use the full available range on each side of the center.
  const range = offset < 0 ? JOYSTICK_CENTER : 1023 - JOYSTICK_CENTER;
  // Scale from zero at the dead zone to the maximum at the endpoint.
  return Math.sign(offset) * MAX_MOVEMENT * (Math.abs(offset) - DEAD_ZONE) / (range - DEAD_ZONE);
}

// Toggle only when a newly pressed state survives the debounce interval.
function updateButton(reading) {
  // Start timing whenever the raw button state changes.
  if (reading !== candidateButton) {
    // Remember the new possible state.
    candidateButton = reading;
    // Record when this uninterrupted state began.
    buttonChangedAt = millis();
  }
  // Accept a change only after repeated stable readings.
  if (candidateButton !== stableButton && millis() - buttonChangedAt >= DEBOUNCE_MS) {
    // Store the debounced state, including releases.
    stableButton = candidateButton;
    // Toggle only on the released-to-pressed transition.
    if (stableButton === 0) {
      // Share the webpage button's state update and LED command.
      setPenState(!penDown);
    }
  }
}

// Reset debounce tracking when a connection or data stream starts again.
function resetButton() {
  // Treat the button as initially released.
  stableButton = 1;
  // Require a new stable press before toggling.
  candidateButton = 1;
  // Restart the debounce clock.
  buttonChangedAt = millis();
}

// Erase saved ink while preserving the current pen position and settings.
function clearDrawing() {
  // Replace all ink with white paper.
  drawingLayer.background(255);
}

// Keep the webpage control, drawing state, and physical LED synchronized.
function setPenState(isDown) {
  // Store the drawing state used by movement and the cursor.
  penDown = isDown;
  // Show the current state on the button.
  penButton.textContent = penDown ? "Pen down" : "Pen up";
  // Expose the toggle state to screen readers.
  penButton.setAttribute("aria-pressed", String(penDown));
  // Send the matching LED command when connected.
  sendPenLed();
}

// Send the pen's on/off state as exactly one raw byte.
async function sendPenLed() {
  // Use full brightness for pen down and zero for pen up.
  const value = penDown ? 255 : 0;
  // Write only while connected and ready.
  if (!connected || disconnecting || !port.opened()) return;
  // Catch asynchronous serial write errors.
  try {
    // Send a raw byte array rather than text digits or a newline.
    await port.write([value]);
  // Report write failures visibly.
  } catch (error) {
    // Keep the drawing while explaining the failed hardware update.
    finishDisconnect("Serial write failed. Reconnect Arduino.");
    // Ask the library to release the failed connection.
    port.close();
  }
}

// Restore disconnected controls without erasing ink or moving the pen.
function finishDisconnect(message) {
  // Stop sensor processing.
  connected = false;
  // End any pending connection attempt.
  connecting = false;
  // End any pending close.
  disconnecting = false;
  // Clear the opening timeout.
  connectStarted = 0;
  // Forget freshness from the previous session.
  lastReading = -Infinity;
  // Reset button tracking for the next connection.
  resetButton();
  // Restore the button label.
  connectButton.textContent = "Connect Arduino";
  // Allow a new connection attempt.
  connectButton.disabled = false;
  // Discard pending LED synchronization for this connection.
  ledNeedsSync = false;
  // Show failures while keeping routine disconnections quiet.
  showConnectionError(message);
}

// Reserve visible status text for connection failures.
function showConnectionError(message) {
  // Put the short error message in the alert area.
  connectionStatus.textContent = message;
  // Remove the empty alert from the compact layout.
  connectionStatus.hidden = message === "";
}
