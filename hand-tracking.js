const video = document.querySelector("#video");
const canvas = document.querySelector("#canvas");
const paintCanvas = document.querySelector("#paintCanvas");
const ctx = canvas.getContext("2d");
const paintCtx = paintCanvas.getContext("2d");
const startButton = document.querySelector("#startButton");
const clearButton = document.querySelector("#clearButton");
const handStatus = document.querySelector("#handStatus");
const fingerCount = document.querySelector("#fingerCount");
const gestureName = document.querySelector("#gestureName");
const gestureOrb = document.querySelector("#gestureOrb");
const cameraCard = document.querySelector(".camera-card");
const joinBurst = document.querySelector("#joinBurst");
const colorButtons = document.querySelectorAll(".tool[data-color]");

let camera;
let isCameraRunning = false;
let paintColor = "#22d3ee";
let lastPoints = {};
let lastPinchState = false;
let lastClearTime = 0;
let lastJoinBurstTime = 0;

const palette = ["#22d3ee", "#fb7185", "#a3e635", "#facc15", "#c084fc"];
let paletteIndex = 0;

const toCanvasPoint = (point) => ({
  x: point.x * paintCanvas.width,
  y: point.y * paintCanvas.height
});

const resizeCanvas = () => {
  const rect = canvas.getBoundingClientRect();
  const width = Math.round(rect.width);
  const height = Math.round(rect.height);

  if (canvas.width === width && canvas.height === height) {
    return;
  }

  const oldPaint = document.createElement("canvas");
  oldPaint.width = paintCanvas.width;
  oldPaint.height = paintCanvas.height;
  oldPaint.getContext("2d").drawImage(paintCanvas, 0, 0);

  canvas.width = width;
  canvas.height = height;
  paintCanvas.width = width;
  paintCanvas.height = height;

  if (oldPaint.width && oldPaint.height) {
    paintCtx.drawImage(oldPaint, 0, 0, width, height);
  }
};

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

const countFingers = (landmarks, handedness) => {
  const fingerTips = [8, 12, 16, 20];
  const fingerPips = [6, 10, 14, 18];
  let count = 0;

  fingerTips.forEach((tip, index) => {
    if (landmarks[tip].y < landmarks[fingerPips[index]].y) {
      count += 1;
    }
  });

  const thumbTip = landmarks[4];
  const thumbIp = landmarks[3];
  const isRightHand = handedness === "Right";

  if (isRightHand ? thumbTip.x < thumbIp.x : thumbTip.x > thumbIp.x) {
    count += 1;
  }

  return count;
};

const setPaintColor = (color) => {
  paintColor = color;
  colorButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.color === color);
  });
  gestureOrb.style.background = color;
  gestureOrb.style.boxShadow = `0 0 42px ${color}`;
};

const drawPaintStroke = (handId, point, isDrawing) => {
  const { x, y } = toCanvasPoint(point);
  const previous = lastPoints[handId];

  if (isDrawing && previous) {
    paintCtx.save();
    paintCtx.lineCap = "round";
    paintCtx.lineJoin = "round";
    paintCtx.strokeStyle = paintColor;
    paintCtx.shadowColor = paintColor;
    paintCtx.shadowBlur = 18;
    paintCtx.lineWidth = 9;
    paintCtx.beginPath();
    paintCtx.moveTo(previous.x, previous.y);
    paintCtx.lineTo(x, y);
    paintCtx.stroke();
    paintCtx.restore();
  }

  lastPoints[handId] = { x, y };
};

const eraseWithPalm = (landmarks) => {
  const palmCenter = [0, 5, 9, 13, 17].reduce(
    (center, index) => ({
      x: center.x + landmarks[index].x / 5,
      y: center.y + landmarks[index].y / 5
    }),
    { x: 0, y: 0 }
  );
  const { x, y } = toCanvasPoint(palmCenter);
  const palmWidth = distance(landmarks[5], landmarks[17]) * paintCanvas.width;
  const radius = clamp(palmWidth * 0.9, 34, 92);

  paintCtx.save();
  paintCtx.globalCompositeOperation = "destination-out";
  paintCtx.filter = "blur(1px)";
  paintCtx.beginPath();
  paintCtx.arc(x, y, radius, 0, Math.PI * 2);
  paintCtx.fill();
  paintCtx.restore();

  ctx.save();
  ctx.strokeStyle = "rgba(247, 244, 236, 0.92)";
  ctx.fillStyle = "rgba(247, 244, 236, 0.12)";
  ctx.lineWidth = 3;
  ctx.setLineDash([10, 10]);
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
};

const clearPaint = () => {
  paintCtx.clearRect(0, 0, paintCanvas.width, paintCanvas.height);
};

const triggerJoinBurst = () => {
  joinBurst.classList.remove("active");
  cameraCard.classList.remove("joining");

  window.requestAnimationFrame(() => {
    joinBurst.classList.add("active");
    cameraCard.classList.add("joining");
  });
};

const drawLabel = (text, x, y) => {
  ctx.save();
  ctx.font = "700 18px Arial";
  const width = ctx.measureText(text).width;
  ctx.fillStyle = "rgba(16, 19, 31, 0.78)";
  ctx.fillRect(x - 8, y - 28, width + 16, 34);
  ctx.fillStyle = "#f7f4ec";
  ctx.fillText(text, x, y - 6);
  ctx.restore();
};

const onResults = (results) => {
  resizeCanvas();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(results.image, 0, 0, canvas.width, canvas.height);

  const handsFound = results.multiHandLandmarks || [];

  if (handsFound.length === 0) {
    handStatus.textContent = "No hand";
    fingerCount.textContent = "0";
    gestureName.textContent = "None";
    gestureOrb.classList.remove("pinching");
    lastPoints = {};
    lastPinchState = false;
    return;
  }

  let totalFingers = 0;
  let pinchDetected = false;
  let openPalmCount = 0;
  const wristPoints = [];
  const activeIds = new Set();

  handsFound.forEach((landmarks, index) => {
    const handedness = results.multiHandedness?.[index]?.label || `Hand ${index + 1}`;
    const handId = `${handedness}-${index}`;
    activeIds.add(handId);

    const fingers = countFingers(landmarks, handedness);
    const pinchDistance = distance(landmarks[4], landmarks[8]);
    const isPinching = pinchDistance < 0.055;
    const indexUp = landmarks[8].y < landmarks[6].y;
    const isOpenPalm = fingers >= 4 && !isPinching;
    const isDrawing = indexUp && !isOpenPalm && !isPinching;

    totalFingers += fingers;
    pinchDetected = pinchDetected || isPinching;
    if (fingers >= 4) {
      openPalmCount += 1;
    }

    wristPoints.push(landmarks[0]);
    drawPaintStroke(handId, landmarks[8], isDrawing);
    if (isOpenPalm) {
      eraseWithPalm(landmarks);
      delete lastPoints[handId];
    }

    drawConnectors(ctx, landmarks, HAND_CONNECTIONS, {
      color: isOpenPalm ? "#f7f4ec" : isPinching ? "#fb7185" : paintColor,
      lineWidth: 4
    });
    drawLandmarks(ctx, landmarks, {
      color: "#a3e635",
      lineWidth: 2,
      radius: 4
    });
    drawLabel(
      isOpenPalm ? "Palm eraser" : isPinching ? "Pinch color" : isDrawing ? "Drawing" : `${fingers} fingers`,
      landmarks[8].x * canvas.width,
      landmarks[8].y * canvas.height
    );
  });

  Object.keys(lastPoints).forEach((key) => {
    if (!activeIds.has(key)) {
      delete lastPoints[key];
    }
  });

  const bothHands = handsFound.length >= 2;
  const handsClose = bothHands && distance(wristPoints[0], wristPoints[1]) < 0.22;

  if (pinchDetected && !lastPinchState) {
    paletteIndex = (paletteIndex + 1) % palette.length;
    setPaintColor(palette[paletteIndex]);
  }

  if (bothHands && openPalmCount >= 2 && handsClose && Date.now() - lastClearTime > 1200) {
    clearPaint();
    triggerJoinBurst();
    lastClearTime = Date.now();
  }

  if (bothHands && handsClose && Date.now() - lastJoinBurstTime > 1800) {
    triggerJoinBurst();
    lastJoinBurstTime = Date.now();
  }

  lastPinchState = pinchDetected;
  handStatus.textContent = bothHands ? "Both hands" : "One hand";
  fingerCount.textContent = totalFingers;
  gestureName.textContent = openPalmCount > 0 ? "Palm erase" : handsClose ? "Clear clap" : pinchDetected ? "Color pinch" : "Draw";
  gestureOrb.classList.toggle("pinching", pinchDetected || handsClose || openPalmCount > 0);
};

const hands = new Hands({
  locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
});

hands.setOptions({
  maxNumHands: 2,
  modelComplexity: 1,
  minDetectionConfidence: 0.7,
  minTrackingConfidence: 0.7
});

hands.onResults(onResults);

startButton.addEventListener("click", async () => {
  if (isCameraRunning) {
    return;
  }

  startButton.disabled = true;
  startButton.textContent = "Starting...";
  handStatus.textContent = "Starting";
  gestureName.textContent = "Camera";

  try {
    camera = new Camera(video, {
      onFrame: async () => {
        await hands.send({ image: video });
      },
      width: 960,
      height: 720
    });

    await camera.start();
    isCameraRunning = true;
    handStatus.textContent = "Camera on";
    gestureName.textContent = "Show hand";
    startButton.textContent = "Camera running";
  } catch (error) {
    console.error(error);
    handStatus.textContent = "Camera blocked";
    gestureName.textContent = "Allow camera";
    startButton.disabled = false;
    startButton.textContent = "Try again";
  }
});

colorButtons.forEach((button) => {
  button.addEventListener("click", () => setPaintColor(button.dataset.color));
});

clearButton.addEventListener("click", clearPaint);

window.addEventListener("resize", resizeCanvas);
resizeCanvas();
