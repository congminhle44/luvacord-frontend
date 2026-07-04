// Backend API Configuration
const API_BASE_URL = "http://127.0.0.1:8000";

// State variables
let activeJobFile = null;
let healthCheckInterval = null;
let scrollSyncEnabled = true;
let chordsData = [];
let lyricsData = [];
let currentActiveView = "lyrics";

// DOM Elements
const apiStatusBadge = document.getElementById("api-status-badge");
const uploadSection = document.getElementById("upload-section");
const progressSection = document.getElementById("progress-section");
const resultsSection = document.getElementById("results-section");
const dropZone = document.getElementById("drop-zone");
const fileInput = document.getElementById("file-input");
const resetButton = document.getElementById("reset-button");
const scrollSyncToggle = document.getElementById("scroll-sync-toggle");

const vocalPlayer = document.getElementById("vocal-player");
const vocalDownload = document.getElementById("vocal-download");
const accompanimentPlayer = document.getElementById("accompaniment-player");
const accompanimentDownload = document.getElementById("accompaniment-download");
const scoreDownload = document.getElementById("score-download");
const chordsTimeline = document.getElementById("chords-timeline");

// Object URLs cache to clean up memory
let vocalObjectURL = null;
let accompanimentObjectURL = null;
let scoreObjectURL = null;

// Initialize Dashboard
document.addEventListener("DOMContentLoaded", () => {
  setupHealthCheck();
  setupDragAndDrop();
  setupEventListeners();
});

// 1. Health Monitoring
function setupHealthCheck() {
  const checkHealth = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/health`);
      if (response.ok) {
        apiStatusBadge.className = "api-status-badge online";
        apiStatusBadge.querySelector(".status-text").textContent =
          "Core Service Connected";
      } else {
        throw new Error("Not OK status");
      }
    } catch (err) {
      apiStatusBadge.className = "api-status-badge offline";
      apiStatusBadge.querySelector(".status-text").textContent =
        "Core Service Offline";
    }
  };

  // Run immediately and every 5 seconds
  checkHealth();
  // healthCheckInterval = setInterval(checkHealth, 5000);
}

// 2. Drag & Drop File Handling
function setupDragAndDrop() {
  // Trigger file browser on click
  dropZone.addEventListener("click", () => fileInput.click());

  fileInput.addEventListener("change", (e) => {
    if (e.target.files.length > 0) {
      handleSelectedFile(e.target.files[0]);
    }
  });

  ["dragenter", "dragover"].forEach((eventName) => {
    dropZone.addEventListener(
      eventName,
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropZone.classList.add("active");
      },
      false,
    );
  });

  ["dragleave", "drop"].forEach((eventName) => {
    dropZone.addEventListener(
      eventName,
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropZone.classList.remove("active");
      },
      false,
    );
  });

  dropZone.addEventListener("drop", (e) => {
    const dt = e.dataTransfer;
    const files = dt.files;
    if (files.length > 0) {
      handleSelectedFile(files[0]);
    }
  });
}

function handleSelectedFile(file) {
  // Basic validation
  const validTypes = ["audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav"];
  const ext = file.name.split(".").pop().toLowerCase();

  if (!validTypes.includes(file.type) && !["mp3", "wav"].includes(ext)) {
    alert("Invalid file format. Please upload an MP3 or WAV file.");
    return;
  }

  activeJobFile = file;
  startPipelineProcess();
}

// 3. Pipeline Orchestration
async function startPipelineProcess() {
  // Hide uploader, show progress card
  uploadSection.classList.add("hidden");
  progressSection.classList.remove("hidden");

  // Reset steps classes
  const steps = [
    "step-ingest",
    "step-isolate",
    "step-transcribe",
    "step-anonymize",
    "step-package",
  ];
  steps.forEach((id) => {
    const el = document.getElementById(id);
    el.className = "step pending";
  });

  // Step Status Animator
  const stepDelays = [
    { id: "step-ingest", duration: 1500 },
    { id: "step-isolate", duration: 8000 },
    { id: "step-transcribe", duration: 6000 },
    { id: "step-anonymize", duration: 3000 },
    { id: "step-package", duration: 1500 },
  ];

  let stepTimer = 0;
  const timerIds = [];

  const updateStepUI = (stepId, state) => {
    const el = document.getElementById(stepId);
    if (el) el.className = `step ${state}`;
  };

  // Run the animated flow simulation to entertain user
  stepDelays.forEach((step, idx) => {
    const timerId = setTimeout(() => {
      // Complete previous step
      if (idx > 0) {
        updateStepUI(stepDelays[idx - 1].id, "completed");
      }
      // Activate current step
      updateStepUI(step.id, "active");
    }, stepTimer);

    timerIds.push(timerId);
    stepTimer += step.duration;
  });

  // Perform API Post request
  const formData = new FormData();
  formData.append("file", activeJobFile);

  try {
    const response = await fetch(`${API_BASE_URL}/process-audio`, {
      method: "POST",
      body: formData,
    });

    // Clear animations timers
    timerIds.forEach((id) => clearTimeout(id));

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(
        errData.detail ||
          `Server returned error status code: ${response.status}`,
      );
    }

    const payload = await response.json();

    // Complete all step indicators
    steps.forEach((id) => updateStepUI(id, "completed"));

    // Tiny delay so user sees final stage completed
    setTimeout(() => {
      progressSection.classList.add("hidden");
      displayResults(payload);
    }, 600);
  } catch (error) {
    timerIds.forEach((id) => clearTimeout(id));
    console.error("Pipeline process failure:", error);
    alert(
      `Failed to process audio:\n${error.message}\n\nPlease verify that your local backend is running (Option 1/2 from start commands).`,
    );
    resetDashboard();
  }
}

// 4. Decode base64 to Blob & Display Results
function displayResults(data) {
  // Clear any existing Object URLs to free memory
  cleanupObjectURLs();

  // Extract assets
  const vocalTrack = data.vocal_track;
  const noVocalTrack = data.no_vocal_track;
  const scoreTrack = data.score;
  chordsData = data.chords || [];
  lyricsData = []; // Decoupled: start with empty lyrics

  // Convert base64 data to blobs
  const vocalBlob = base64ToBlob(vocalTrack.data, vocalTrack.mime_type);
  const accompanimentBlob = base64ToBlob(
    noVocalTrack.data,
    noVocalTrack.mime_type,
  );
  const scoreBlob = base64ToBlob(scoreTrack.data, scoreTrack.mime_type);

  // Generate Object URLs
  vocalObjectURL = URL.createObjectURL(vocalBlob);
  accompanimentObjectURL = URL.createObjectURL(accompanimentBlob);
  scoreObjectURL = URL.createObjectURL(scoreBlob);

  // Load Vocal Player
  vocalPlayer.src = vocalObjectURL;
  vocalDownload.href = vocalObjectURL;
  vocalDownload.download = vocalTrack.filename;

  // Load Accompaniment Player
  accompanimentPlayer.src = accompanimentObjectURL;
  accompanimentDownload.href = accompanimentObjectURL;
  accompanimentDownload.download = noVocalTrack.filename;

  // Load MIDI download
  scoreDownload.href = scoreObjectURL;
  scoreDownload.download = scoreTrack.filename;

  // Render chords timeline and skeleton lyrics loader
  renderChordsTimeline();
  renderLyricsTimeline();

  // Show Results Dashboard immediately
  resultsSection.classList.remove("hidden");

  // Asynchronously stream lyrics from the SSE endpoint
  if (data.job_id && vocalTrack.filename) {
    streamLyricsFromServer(data.job_id, vocalTrack.filename);
  }
}

function base64ToBlob(base64, contentType) {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return new Blob([bytes], { type: contentType });
}

// Helper to format duration to mm:ss
function formatTime(seconds) {
  const m = Math.floor(seconds / 60)
    .toString()
    .padStart(2, "0");
  const s = Math.floor(seconds % 60)
    .toString()
    .padStart(2, "0");
  return `${m}:${s}`;
}

// Render Chords
function renderChordsTimeline() {
  chordsTimeline.innerHTML = "";

  if (chordsData.length === 0) {
    chordsTimeline.innerHTML =
      '<div style="padding: 1.5rem; text-align: center; color: var(--text-muted);">No chords recognized.</div>';
    return;
  }

  chordsData.forEach((item, index) => {
    const chordDiv = document.createElement("div");
    chordDiv.className = "chord-item";
    chordDiv.dataset.index = index;
    chordDiv.dataset.time = item.time;
    chordDiv.dataset.duration = item.duration;

    chordDiv.innerHTML = `
      <span class="chord-time">${formatTime(item.time)}</span>
      <span class="chord-name">${item.chord}</span>
      <span class="chord-duration">${item.duration.toFixed(1)}s</span>
    `;

    // Click to seek accompaniment player to chord start time
    chordDiv.addEventListener("click", () => {
      accompanimentPlayer.currentTime = item.time;
      vocalPlayer.currentTime = item.time;
      accompanimentPlayer.play();
      vocalPlayer.play();
    });

    chordsTimeline.appendChild(chordDiv);
  });
}

function mapChordsToLyrics() {
  if (lyricsData.length === 0 || chordsData.length === 0) return;

  // Clear existing chord mappings from words
  lyricsData.forEach((segment) => {
    segment.words.forEach((word) => {
      delete word.chord;
    });
  });

  // Assign chords to the closest starting word
  chordsData.forEach((chord) => {
    let closestWord = null;
    let minDistance = Infinity;

    lyricsData.forEach((segment) => {
      segment.words.forEach((word) => {
        const dist = Math.abs(word.time - chord.time);
        if (dist < minDistance) {
          minDistance = dist;
          closestWord = word;
        }
      });
    });

    if (closestWord && minDistance < 3.0) {
      closestWord.chord = chord.chord;
    }
  });
}

function renderLyricsTimeline() {
  const lyricsContainer = document.getElementById("lyrics-container");

  if (lyricsData.length === 0) {
    // Render the loading skeleton if lyricsData is empty
    lyricsContainer.innerHTML = `
      <div class="lyrics-skeleton" id="lyrics-skeleton">
        <div class="skeleton-line-title">Processing and transcribing lyrics...</div>
        <div class="skeleton-line"></div>
        <div class="skeleton-line"></div>
        <div class="skeleton-line"></div>
        <div class="skeleton-line"></div>
      </div>
    `;
    return;
  }

  lyricsContainer.innerHTML = "";
  lyricsData.forEach((segment, segmentIdx) => {
    renderSingleLyricSegment(segment, segmentIdx);
  });
}

async function streamLyricsFromServer(jobId, vocalFilename) {
  const lyricsContainer = document.getElementById("lyrics-container");
  const eventSourceUrl = `${API_BASE_URL}/stream-lyrics?job_id=${jobId}&vocal_filename=${vocalFilename}`;
  const eventSource = new EventSource(eventSourceUrl);

  let isFirstSegment = true;

  // Active status messages during transcription
  const statusMessages = [
    "Initializing (Thinking)...",
    "Analyzing audio frequency and vocal structure (Preparing)...",
    "Transcribing syllables and vocals (Transcribing)...",
    "Aligning rhythms and matching chords (Almost done)...",
    "Finalizing lyrics output...",
  ];
  let msgIdx = 0;

  const titleEl = document.querySelector(".skeleton-line-title");
  if (titleEl) {
    titleEl.textContent = statusMessages[0];
  }

  const statusInterval = setInterval(() => {
    msgIdx = Math.min(msgIdx + 1, statusMessages.length - 1);
    const el = document.querySelector(".skeleton-line-title");
    if (el) {
      el.textContent = statusMessages[msgIdx];
    }
  }, 4500);

  const cleanupInterval = () => {
    clearInterval(statusInterval);
  };

  eventSource.onmessage = (event) => {
    if (event.data === "[DONE]") {
      console.log("Lyrics streaming completed successfully.");
      cleanupInterval();
      eventSource.close();
      return;
    }

    try {
      const segment = JSON.parse(event.data);
      if (segment.error) {
        throw new Error(segment.error);
      }

      // Clear the skeleton loader once the first lyrics line arrives
      if (isFirstSegment) {
        cleanupInterval();
        lyricsContainer.innerHTML = "";
        isFirstSegment = false;
      }

      lyricsData.push(segment);
      mapChordsToLyricsForSegment(segment);
      renderSingleLyricSegment(segment, lyricsData.length - 1);
    } catch (err) {
      console.error("Error processing streaming lyrics segment:", err);
    }
  };

  eventSource.onerror = (err) => {
    console.error("Lyrics EventSource connection error:", err);
    cleanupInterval();
    eventSource.close();

    // Fallback if the connection failed before receiving any segment
    if (isFirstSegment) {
      lyricsContainer.innerHTML =
        '<div style="padding: 1.5rem; text-align: center; color: var(--text-muted);">Could not extract lyrics from the audio track.</div>';
    }
  };
}

function mapChordsToLyricsForSegment(segment) {
  if (chordsData.length === 0 || !segment.words) return;

  const segmentStart = segment.time;
  const segmentEnd = segment.time + segment.duration;

  // Filter chords falling within the time boundaries of this segment (with 1s padding)
  const segmentChords = chordsData.filter(
    (chord) =>
      chord.time >= segmentStart - 1.0 && chord.time <= segmentEnd + 1.0,
  );

  segmentChords.forEach((chord) => {
    let closestWord = null;
    let minDistance = Infinity;

    segment.words.forEach((word) => {
      const dist = Math.abs(word.time - chord.time);
      if (dist < minDistance) {
        minDistance = dist;
        closestWord = word;
      }
    });

    // Assign if the chord falls within 1.5 seconds of the word's start time
    if (closestWord && minDistance < 1.5) {
      closestWord.chord = chord.chord;
    }
  });
}

function renderSingleLyricSegment(segment, segmentIdx) {
  const lyricsContainer = document.getElementById("lyrics-container");

  const lineDiv = document.createElement("div");
  lineDiv.className = "lyric-line";
  lineDiv.dataset.index = segmentIdx;
  lineDiv.dataset.time = segment.time;
  lineDiv.dataset.duration = segment.duration;

  // Render each word
  segment.words.forEach((word, wordIdx) => {
    const wordGroup = document.createElement("div");
    // Add streaming class to trigger the staggered typing fade-in animation
    wordGroup.className = "word-group streaming";
    wordGroup.style.animationDelay = `${wordIdx * 45}ms`; // 45ms staggered delay for a fluid typing visual

    if (word.chord) {
      const chordSpan = document.createElement("span");
      chordSpan.className = "word-chord";
      chordSpan.textContent = word.chord;
      wordGroup.appendChild(chordSpan);
    }

    const wordText = document.createElement("span");
    wordText.className = "word-text";
    wordText.dataset.segmentIndex = segmentIdx;
    wordText.dataset.wordIndex = wordIdx;
    wordText.dataset.time = word.time;
    wordText.dataset.duration = word.duration;
    wordText.textContent = word.word;

    wordGroup.appendChild(wordText);
    lineDiv.appendChild(wordGroup);
  });

  lineDiv.addEventListener("click", () => {
    const targetTime = segment.time;
    accompanimentPlayer.currentTime = targetTime;
    vocalPlayer.currentTime = targetTime;
    accompanimentPlayer.play();
    vocalPlayer.play();
  });

  lyricsContainer.appendChild(lineDiv);

  // Auto-scroll the container to keep up with the stream
  if (scrollSyncEnabled) {
    lineDiv.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
    });
  }
}

// 5. Chord Playback Sync
function setupEventListeners() {
  const tabLyricsBtn = document.getElementById("tab-lyrics-btn");
  const tabChordsBtn = document.getElementById("tab-chords-btn");
  const lyricsContainer = document.getElementById("lyrics-container");
  const chordsTimeline = document.getElementById("chords-timeline");
  const sectionDesc = document.getElementById("chords-section-desc");

  // Tab switching
  tabLyricsBtn.addEventListener("click", () => {
    currentActiveView = "lyrics";
    tabLyricsBtn.classList.add("active");
    tabChordsBtn.classList.remove("active");
    lyricsContainer.classList.remove("hidden");
    chordsTimeline.classList.add("hidden");
    sectionDesc.textContent =
      "Lyrics synced with vocals. Chords are aligned directly above the words.";
  });

  tabChordsBtn.addEventListener("click", () => {
    currentActiveView = "chords";
    tabChordsBtn.classList.add("active");
    tabLyricsBtn.classList.remove("active");
    chordsTimeline.classList.remove("hidden");
    lyricsContainer.classList.add("hidden");
    sectionDesc.textContent =
      "Click a chord to seek the audio player to that exact time.";
  });

  const syncPlaybackTime = (currentTime) => {
    // 1. Sync Chord Timeline Highlight
    let activeChordIdx = -1;
    for (let i = 0; i < chordsData.length; i++) {
      const start = chordsData[i].time;
      const duration = chordsData[i].duration;
      if (currentTime >= start && currentTime < start + duration) {
        activeChordIdx = i;
        break;
      }
    }
    if (activeChordIdx === -1) {
      for (let i = chordsData.length - 1; i >= 0; i--) {
        if (currentTime >= chordsData[i].time) {
          activeChordIdx = i;
          break;
        }
      }
    }

    const chordItems = chordsTimeline.querySelectorAll(".chord-item");
    chordItems.forEach((el) => el.classList.remove("active"));

    if (activeChordIdx !== -1) {
      const activeEl = chordsTimeline.querySelector(
        `.chord-item[data-index="${activeChordIdx}"]`,
      );
      if (activeEl) {
        activeEl.classList.add("active");
        if (scrollSyncEnabled && currentActiveView === "chords") {
          activeEl.scrollIntoView({
            behavior: "smooth",
            block: "nearest",
          });
        }
      }
    }

    // 2. Sync Lyrics Highlight (Active Line and Active Word)
    let activeLineIdx = -1;
    for (let i = 0; i < lyricsData.length; i++) {
      const start = lyricsData[i].time;
      const duration = lyricsData[i].duration;
      if (currentTime >= start && currentTime < start + duration) {
        activeLineIdx = i;
        break;
      }
    }
    if (activeLineIdx === -1) {
      for (let i = lyricsData.length - 1; i >= 0; i--) {
        if (currentTime >= lyricsData[i].time) {
          activeLineIdx = i;
          break;
        }
      }
    }

    const lines = lyricsContainer.querySelectorAll(".lyric-line");
    lines.forEach((el) => el.classList.remove("active"));

    if (activeLineIdx !== -1) {
      const activeLineEl = lyricsContainer.querySelector(
        `.lyric-line[data-index="${activeLineIdx}"]`,
      );
      if (activeLineEl) {
        activeLineEl.classList.add("active");
        if (scrollSyncEnabled && currentActiveView === "lyrics") {
          activeLineEl.scrollIntoView({
            behavior: "smooth",
            block: "nearest",
          });
        }
      }
    }

    // Highlight individual word
    let activeWordSegmentIdx = -1;
    let activeWordIdx = -1;
    for (let i = 0; i < lyricsData.length; i++) {
      const segment = lyricsData[i];
      for (let j = 0; j < segment.words.length; j++) {
        const word = segment.words[j];
        if (
          currentTime >= word.time &&
          currentTime < word.time + word.duration
        ) {
          activeWordSegmentIdx = i;
          activeWordIdx = j;
          break;
        }
      }
      if (activeWordSegmentIdx !== -1) break;
    }

    const words = lyricsContainer.querySelectorAll(".word-text");
    words.forEach((el) => el.classList.remove("active"));

    if (activeWordSegmentIdx !== -1 && activeWordIdx !== -1) {
      const activeWordEl = lyricsContainer.querySelector(
        `.word-text[data-segment-index="${activeWordSegmentIdx}"][data-word-index="${activeWordIdx}"]`,
      );
      if (activeWordEl) {
        activeWordEl.classList.add("active");
      }
    }
  };

  accompanimentPlayer.addEventListener("timeupdate", () => {
    syncPlaybackTime(accompanimentPlayer.currentTime);
  });

  vocalPlayer.addEventListener("timeupdate", () => {
    syncPlaybackTime(vocalPlayer.currentTime);
  });

  // Toggle Scroll Sync Button
  scrollSyncToggle.addEventListener("click", () => {
    scrollSyncEnabled = !scrollSyncEnabled;
    if (scrollSyncEnabled) {
      scrollSyncToggle.classList.remove("disabled");
      scrollSyncToggle.querySelector(".indicator-active").textContent = "●";
    } else {
      scrollSyncToggle.classList.add("disabled");
      scrollSyncToggle.querySelector(".indicator-active").textContent = "○";
    }
  });

  // Reset flow
  resetButton.addEventListener("click", resetDashboard);
}

// Reset Dashboard
function resetDashboard() {
  cleanupObjectURLs();

  activeJobFile = null;
  chordsData = [];
  lyricsData = [];
  currentActiveView = "lyrics";

  // Reset Tab UI
  document.getElementById("tab-lyrics-btn").classList.add("active");
  document.getElementById("tab-chords-btn").classList.remove("active");
  document.getElementById("lyrics-container").classList.remove("hidden");
  document.getElementById("chords-timeline").classList.add("hidden");
  document.getElementById("chords-section-desc").textContent =
    "Lyrics synced with vocals. Chords are aligned directly above the words.";

  vocalPlayer.pause();
  vocalPlayer.src = "";
  accompanimentPlayer.pause();
  accompanimentPlayer.src = "";

  fileInput.value = "";

  resultsSection.classList.add("hidden");
  progressSection.classList.add("hidden");
  uploadSection.classList.remove("hidden");
}

function cleanupObjectURLs() {
  if (vocalObjectURL) {
    URL.revokeObjectURL(vocalObjectURL);
    vocalObjectURL = null;
  }
  if (accompanimentObjectURL) {
    URL.revokeObjectURL(accompanimentObjectURL);
    accompanimentObjectURL = null;
  }
  if (scoreObjectURL) {
    URL.revokeObjectURL(scoreObjectURL);
    scoreObjectURL = null;
  }
}
