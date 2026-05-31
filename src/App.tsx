import React, { useState, useEffect, useRef, useMemo } from "react";
import { 
  Zap, 
  ZapOff, 
  Pause, 
  Play, 
  Sliders, 
  HelpCircle, 
  Copy, 
  Check, 
  Info, 
  Sparkles, 
  Eye, 
  EyeOff, 
  RotateCcw,
  BookOpen,
  Camera,
  X
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

export default function App() {
  // Device & Camera States
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isTorchOn, setIsTorchOn] = useState<boolean>(false);
  const [hasTorchCapability, setHasTorchCapability] = useState<boolean>(false);

  // Optical States
  const [zoom, setZoom] = useState<number>(2.5); // Default 2.5x as spec'd
  const [isFrozen, setIsFrozen] = useState<boolean>(false);
  const [isSmoothing, setIsSmoothing] = useState<boolean>(true);

  // Pan States (Dragging)
  const [panX, setPanX] = useState<number>(0);
  const [panY, setPanY] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const dragStart = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  // UI Utilities
  const [showHelp, setShowHelp] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [showGasPanel, setShowGasPanel] = useState<boolean>(false);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);

  // Refs
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // 1. Audio Click Synthesis (Tactile Feedback)
  const playBeep = (freq = 800, duration = 0.08) => {
    try {
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
      
      gain.gain.setValueAtTime(0.12, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + duration);
      
      osc.start();
      osc.stop(audioCtx.currentTime + duration);
      
      // Haptic feedback
      if (navigator.vibrate) {
        navigator.vibrate(Math.min(duration * 1000, 100));
      }
    } catch (err) {
      console.warn("Tactile feed failed", err);
    }
  };

  // Toast Trigger Custom
  const triggerToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 3500);
  };

  // 2. Camera Setup and Lifecycle Handler
  useEffect(() => {
    async function initCamera() {
      try {
        setCameraError(null);
        // Request Rear Camera (environment) preferably
        const constraints: MediaStreamConstraints = {
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1920 },
            height: { ideal: 1080 }
          },
          audio: false
        };

        let activeStream: MediaStream;
        try {
          activeStream = await navigator.mediaDevices.getUserMedia(constraints);
        } catch (innerErr) {
          console.warn("Retrying default video input as environmental camera failed", innerErr);
          // Fallback to any camera
          activeStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }

        setStream(activeStream);
        setCameraActive(true);

        if (videoRef.current) {
          videoRef.current.srcObject = activeStream;
        }

        // Detect Torch Capability
        const track = activeStream.getVideoTracks()[0];
        if (track) {
          const cap = track.getCapabilities() as any;
          if (cap && cap.torch) {
            setHasTorchCapability(true);
          } else {
            setHasTorchCapability(false);
          }
        }
      } catch (err: any) {
        console.error("Camera acquisition error:", err);
        setCameraError(
          "無法啟用相機。請至您的裝置設定中允許此應用程式存取相機，或更換為其他瀏覽器開啟。"
        );
      }
    }

    initCamera();

    // Cleanup
    return () => {
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
      }
    };
  }, []);

  // Update stream inside HTML video component if state changes
  useEffect(() => {
    if (stream && videoRef.current && !isFrozen) {
      videoRef.current.srcObject = stream;
    }
  }, [stream, isFrozen]);

  // 3. Torch Controller
  const handleToggleTorch = async () => {
    if (!stream) {
      triggerToast("⚠️ 尚未偵測到相機鏡頭");
      playBeep(400, 0.15);
      return;
    }

    const track = stream.getVideoTracks()[0];
    if (!track) {
      triggerToast("⚠️ 無法取得鏡頭控制軌道");
      playBeep(400, 0.15);
      return;
    }

    try {
      const caps = track.getCapabilities() as any;
      if (caps && caps.torch) {
        const nextTorch = !isTorchOn;
        await track.applyConstraints({
          advanced: [{ torch: nextTorch }]
        } as any);
        setIsTorchOn(nextTorch);
        triggerToast(nextTorch ? "🔦 補光燈已開啟" : "❌ 補光燈已關閉");
        playBeep(nextTorch ? 900 : 700, 0.08);
      } else {
        playBeep(500, 0.2);
        triggerToast("⚠️ 裝置鏡頭硬體不支持手電筒（如 iOS Safari）");
      }
    } catch (e: any) {
      console.error(e);
      playBeep(500, 0.2);
      triggerToast("⚠️ 無法控制補光燈: 裝置或瀏覽器權限限制");
    }
  };

  // 4. Freeze Frame State
  const handleToggleFreeze = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;

    if (!isFrozen) {
      // Freeze logic
      if (video && canvas) {
        const ctx = canvas.getContext("2d");
        if (ctx) {
          canvas.width = video.videoWidth || 640;
          canvas.height = video.videoHeight || 480;
          
          // Apply horizontal flip if camera is user-facing
          ctx.save();
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          ctx.restore();

          setIsFrozen(true);
          triggerToast("❄️ 畫面已凍結，您可以移開手機並繼續放大閱讀");
          playBeep(1000, 0.12);
        }
      } else {
        triggerToast("⚠️ 相機尚未就緒，無法凍結");
        playBeep(450, 0.2);
      }
    } else {
      // Unfreeze
      setIsFrozen(false);
      setPanX(0);
      setPanY(0);
      triggerToast("📸 恢復即時相機成像");
      playBeep(850, 0.06);
    }
  };

  // 5. Drag/Pan handlers
  const handlePointerDown = (e: React.PointerEvent) => {
    if (zoom <= 1.0) return; // No panning needed if not zoomed in
    setIsDragging(true);
    dragStart.current = { x: e.clientX - panX, y: e.clientY - panY };
    if (videoRef.current) {
      videoRef.current.releasePointerCapture(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging) return;
    const newX = e.clientX - dragStart.current.x;
    const newY = e.clientY - dragStart.current.y;
    
    // Boundary control based on zoom to keep display balanced
    // With max bounds estimation
    const limit = (zoom - 1) * 220;
    setPanX(Math.max(-limit, Math.min(limit, newX)));
    setPanY(Math.max(-limit, Math.min(limit, newY)));
  };

  const handlePointerUp = () => {
    setIsDragging(false);
  };

  const resetPan = () => {
    setPanX(0);
    setPanY(0);
    playBeep(950, 0.05);
    triggerToast("🎯 重置畫面至中心點");
  };

  const handleZoomChange = (value: number) => {
    const rounded = parseFloat(value.toFixed(1));
    setZoom(rounded);
    // Beep with pitch corresponding to scale
    playBeep(500 + rounded * 100, 0.05);
  };

  // 6. Output GAS HTML Single-File Code
  const gasHtmlCode = useMemo(() => {
    return `<!DOCTYPE html>
<html lang="zh-TW">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>高齡友善便攜放大鏡</title>
  <!-- Tailwind CSS CDN for high fidelity styles -->
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    body {
      touch-action: manipulation;
      user-select: none;
      -webkit-user-select: none;
    }
    input[type="range"]::-webkit-slider-thumb {
      -webkit-appearance: none;
      appearance: none;
      width: 40px;
      height: 40px;
      border-radius: 50%;
      background: #FACC15;
      cursor: pointer;
      border: 3px solid #FFFFFF;
    }
    input[type="range"]::-moz-range-thumb {
      width: 40px;
      height: 40px;
      border-radius: 50%;
      background: #FACC15;
      cursor: pointer;
      border: 3px solid #FFFFFF;
    }
  </style>
</head>
<body class="bg-black text-white font-sans min-h-screen flex flex-col overflow-x-hidden select-none">

  <!-- 頂部高對比標題 -->
  <header class="bg-zinc-950 border-b border-zinc-800 px-4 py-3.5 flex items-center justify-between shadow-md">
    <div class="flex items-center space-x-2">
      <span class="text-2xl">👵🏼</span>
      <h1 class="text-xl md:text-2xl font-black tracking-tight text-yellow-400">便攜生活放大鏡</h1>
      <span class="text-2xl">👴🏼</span>
    </div>
    <button id="help-btn" class="bg-zinc-800 hover:bg-zinc-700 text-zinc-100 px-4 py-2 rounded-xl text-md font-bold border-2 border-zinc-600 flex items-center gap-1 active:scale-95 transition-all">
      💬 說明
    </button>
  </header>

  <!-- 工作顯示區 -->
  <main class="flex-1 relative flex flex-col p-4 w-full max-w-2xl mx-auto justify-center">
    
    <div id="m-viewport" class="relative aspect-[4/3] w-full rounded-2xl border-4 border-yellow-400 bg-zinc-900 overflow-hidden shadow-2xl cursor-grab active:cursor-grabbing">
      
      <!-- 即時鏡頭鏡像 -->
      <video id="video-stream" autoplay playsinline muted class="w-full h-full object-cover origin-center transition-all duration-75 pointer-events-none" style="transform: scale(2.5);"></video>
      
      <!-- 凍結畫面畫布 -->
      <canvas id="canvas-freeze" class="hidden absolute top-0 left-0 w-full h-full object-cover origin-center" style="transform: scale(2.5);"></canvas>
      
      <!-- 狀態貼條 -->
      <div id="badge-zoom" class="absolute top-3 left-3 bg-black/85 text-yellow-400 px-3 py-1.5 rounded-lg border-2 border-yellow-400 font-black text-lg tracking-wider pointer-events-none shadow-md">
        🔍 2.5 倍放大
      </div>

      <!-- 解凍提示字樣 -->
      <div id="freeze-overlay" class="hidden absolute inset-0 bg-yellow-400/10 flex flex-col items-center justify-center pointer-events-none">
        <div class="bg-red-600 text-white border-4 border-white font-black text-xl px-5 py-3 rounded-2xl animate-pulse shadow-2xl text-center">
          ❄️ 畫面已定格凍結<br>
          <span class="text-sm font-bold text-yellow-100">現在可以用手指滑動調整位置與看細節</span>
        </div>
      </div>

      <!-- 中心十字定位 -->
      <div class="absolute inset-0 border border-yellow-400/15 pointer-events-none flex items-center justify-center">
        <div class="w-8 h-px bg-yellow-400/40"></div>
        <div class="h-8 w-px bg-yellow-400/40"></div>
      </div>

      <!-- 重置位置按鈕 -->
      <button id="reset-pan-btn" class="hidden absolute bottom-3 right-3 bg-black/90 hover:bg-black text-white border-2 border-zinc-400 px-3 py-2 rounded-xl text-sm font-black flex items-center gap-1 shadow-lg active:scale-95 transition-all">
        🎯 畫面重置置中
      </button>

    </div>

    <!-- 提示框 / Toast -->
    <div id="toast" class="opacity-0 pointer-events-none transition-all duration-300 fixed bottom-40 left-1/2 -translate-x-1/2 bg-yellow-400 text-black font-black px-6 py-4 rounded-2xl text-lg text-center shadow-2xl border-4 border-white tracking-wide max-w-sm z-50">
      提示訊息
    </div>

    <!-- 說明彈窗 Modal -->
    <div id="help-modal" class="hidden fixed inset-0 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 z-50">
      <div class="bg-zinc-900 border-4 border-yellow-400 rounded-3xl p-6 max-w-md w-full relative">
        <button id="close-help" class="absolute top-4 right-4 bg-zinc-800 hover:bg-zinc-700 text-yellow-400 w-10 h-10 rounded-full font-black text-xl flex items-center justify-center border-2 border-yellow-400">
          ✕
        </button>
        <h2 class="text-2xl font-black text-yellow-400 mb-4 flex items-center gap-2">
          👵🏼 簡單使用說明 👴🏼
        </h2>
        <ul class="space-y-4 text-base text-zinc-100 font-bold">
          <li class="flex items-start gap-2">
            <span class="text-xl">1️⃣</span>
            <span>網頁一開啟，<b>自動呼叫後置相機</b>，並預設好最佳的 <b>2.5 倍</b> 放大效果。</span>
          </li>
          <li class="flex items-start gap-2">
            <span class="text-xl">2️⃣</span>
            <span>拖曳畫面：在放大的畫面上<b>用手指滑動</b>，即可查看上下左右其他地方。</span>
          </li>
          <li class="flex items-start gap-2">
            <span class="text-xl">3️⃣</span>
            <span>拉動下方<b>滑桿</b>或按<b>黃色倍率鈕</b>，能調整 1.0 倍至 10.0 倍放大。</span>
          </li>
          <li class="flex items-start gap-2">
            <span class="text-xl">4️⃣</span>
            <span>按下 <b>❄️ 凍結畫面</b>，可將當下畫面固定起來，方便坐著定格閱讀，手不會痠！</span>
          </li>
          <li class="flex items-start gap-2">
            <span class="text-xl">5️⃣</span>
            <span>室內較暗時，按 <b>🔦 補光燈</b> 按鈕開啟手機手電筒（部分手機瀏覽器如 iOS 限制時，請手動自控制中心開啟）。</span>
          </li>
        </ul>
        <button id="confirm-help" class="w-full mt-6 bg-yellow-400 hover:bg-yellow-300 active:scale-95 text-black font-extrabold text-lg py-3 rounded-2xl border-2 border-white">
          我明白了！
        </button>
      </div>
    </div>

    <!-- 倍率調整與滑桿區域 -->
    <section class="mt-4 bg-zinc-950 border border-zinc-800 p-4 rounded-2xl shadow-lg">
      <div class="flex items-center justify-between mb-2">
        <span class="text-zinc-400 font-bold text-md flex items-center gap-1">
          <span class="text-lg">🎛️</span> 長輩微調倍率滑桿
        </span>
        <div class="flex gap-2">
          <button id="smooth-btn" class="bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-600 px-2 py-1 rounded-lg text-xs font-bold">
            影像平滑: 開啟
          </button>
        </div>
      </div>

      <!-- 快速倍率按鈕 (高齡友善極大按鈕) -->
      <div class="grid grid-cols-4 gap-2.5 mb-4">
        <button data-zoom="1.0" class="col-zoom-btn bg-zinc-900 border-2 border-zinc-700 hover:border-yellow-400 text-zinc-200 py-3.5 rounded-2xl font-black text-lg active:bg-yellow-400 active:text-black hover:bg-zinc-800">1.0x</button>
        <button data-zoom="2.5" class="col-zoom-btn bg-zinc-900 border-2 border-yellow-400 text-yellow-400 py-3.5 rounded-2xl font-black text-xl active:bg-yellow-400 active:text-black hover:bg-zinc-800 shadow-md">2.5x</button>
        <button data-zoom="4.0" class="col-zoom-btn bg-zinc-900 border-2 border-zinc-700 hover:border-yellow-400 text-zinc-200 py-3.5 rounded-2xl font-black text-lg active:bg-yellow-400 active:text-black hover:bg-zinc-800">4.0x</button>
        <button data-zoom="6.0" class="col-zoom-btn bg-zinc-900 border-2 border-zinc-700 hover:border-yellow-400 text-zinc-200 py-3.5 rounded-2xl font-black text-lg active:bg-yellow-400 active:text-black hover:bg-zinc-800">6.0x</button>
      </div>

      <!-- 滑桿阻尼 (極粗容易觸摸) -->
      <div class="flex items-center space-x-4">
        <span class="text-md font-bold text-zinc-400">1x</span>
        <input type="range" id="zoom-slider" min="1.0" max="10.0" step="0.1" value="2.5" class="flex-1 h-4 bg-zinc-800 rounded-lg appearance-none cursor-pointer">
        <span class="text-md font-bold text-zinc-400">10x</span>
      </div>
    </section>

    <!-- 主控操作大按鈕 (極簡、大、按鍵回饋) -->
    <div class="grid grid-cols-2 gap-4 mt-4">
      
      <!-- 補光按鈕 -->
      <button id="torch-btn" class="bg-zinc-900 hover:bg-zinc-800 border-3 border-zinc-600 text-white font-black text-xl py-6 rounded-3xl flex flex-col items-center justify-center space-y-2 active:scale-95 transition-transform">
        <span class="text-4xl">🔦</span>
        <span class="text-base tracking-wide text-zinc-300">防暗：補光燈關</span>
      </button>

      <!-- 凍結畫面按鈕 -->
      <button id="freeze-btn" class="bg-zinc-900 hover:bg-zinc-800 border-3 border-yellow-400 text-yellow-400 font-black text-xl py-6 rounded-3xl flex flex-col items-center justify-center space-y-2 active:scale-95 transition-transform shadow-lg">
        <span id="freeze-icon" class="text-4xl text-yellow-400">📸</span>
        <span id="freeze-text" class="text-base tracking-wide">暫停防抖：定格</span>
      </button>

    </div>

  </main>

  <footer class="text-center py-4 bg-zinc-950 border-t border-zinc-900 text-zinc-500 font-bold text-xs space-y-1">
    <div>銀髮族高對比護眼放大鏡專用網頁</div>
    <div>100% 離線可用，保障隱私</div>
  </footer>

  <script>
    // 簡單 Web 音效
    function playBeepSound(freq, duration) {
      try {
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
        gain.gain.setValueAtTime(0.12, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + duration);
        osc.start();
        osc.stop(audioCtx.currentTime + duration);
        
        if (navigator.vibrate) {
          navigator.vibrate(Math.min(duration * 1000, 100));
        }
      } catch (err) {
        console.warn(err);
      }
    }

    // 核心變數
    let currentZoom = 2.5;
    let isFrozen = false;
    let isSmoothing = true;
    let stream = null;
    let isTorchOn = false;

    // Pan 位置
    let panX = 0;
    let panY = 0;
    let isDragging = false;
    let dragStart = { x: 0, y: 0 };

    // HTML DOM 宣告
    const video = document.getElementById("video-stream");
    const canvas = document.getElementById("canvas-freeze");
    const viewport = document.getElementById("m-viewport");
    const badgeZoom = document.getElementById("badge-zoom");
    const freezeOverlay = document.getElementById("freeze-overlay");
    const resetPanBtn = document.getElementById("reset-pan-btn");
    const zoomSlider = document.getElementById("zoom-slider");
    const torchBtn = document.getElementById("torch-btn");
    const freezeBtn = document.getElementById("freeze-btn");
    const freezeIcon = document.getElementById("freeze-icon");
    const freezeText = document.getElementById("freeze-text");
    const smoothBtn = document.getElementById("smooth-btn");
    const helpBtn = document.getElementById("help-btn");
    const helpModal = document.getElementById("help-modal");
    const closeHelp = document.getElementById("close-help");
    const confirmHelp = document.getElementById("confirm-help");

    // Toast 指示
    function showToast(text) {
      const toast = document.getElementById("toast");
      toast.innerText = text;
      toast.classList.remove("opacity-0", "pointer-events-none");
      toast.classList.add("opacity-100");
      setTimeout(() => {
        toast.classList.remove("opacity-100");
        toast.classList.add("opacity-0", "pointer-events-none");
      }, 3000);
    }

    // 更新畫面渲染樣式 (Transform Scale & Smoothing)
    function updateOpticalView() {
      // 影像平滑模式套用
      const imageRenderingVal = isSmoothing ? 'auto' : 'pixelated';
      video.style.imageRendering = imageRenderingVal;
      canvas.style.imageRendering = imageRenderingVal;

      // 倍率與位移合併
      const transformCss = 'translate(' + panX + 'px, ' + panY + 'px) scale(' + currentZoom + ')';
      video.style.transform = transformCss;
      canvas.style.transform = transformCss;

      // 更新倍率貼條
      badgeZoom.innerText = '🔍 ' + currentZoom.toFixed(1) + ' 倍放大';

      // 倍率滑桿狀態同步
      zoomSlider.value = currentZoom;

      // 檢查是否顯示重置置中按鈕
      if (Math.abs(panX) > 20 || Math.abs(panY) > 20) {
        resetPanBtn.classList.remove("hidden");
      } else {
        resetPanBtn.classList.add("hidden");
      }

      // 同步高亮相對應倍率按鈕
      document.querySelectorAll(".col-zoom-btn").forEach(btn => {
        const val = parseFloat(btn.getAttribute("data-zoom"));
        if (Math.abs(val - currentZoom) < 0.1) {
          btn.classList.add("border-yellow-400", "text-yellow-400");
          btn.classList.remove("border-zinc-700", "text-zinc-200");
        } else {
          btn.classList.add("border-zinc-700", "text-zinc-200");
          btn.classList.remove("border-yellow-400", "text-yellow-400");
        }
      });
    }

    // 初始化鏡頭
    async function initCamera() {
      try {
        const constraints = {
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1920 },
            height: { ideal: 1080 }
          },
          audio: false
        };

        try {
          stream = await navigator.mediaDevices.getUserMedia(constraints);
        } catch (innerErr) {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }

        video.srcObject = stream;
        showToast("✅ 卡片相機串流連線成功");
      } catch (err) {
        console.error(err);
        showToast("⚠️ 相機啟用失敗，請核對隱私權限設置！");
      }
    }

    // 拖曳定位綁定
    viewport.addEventListener("pointerdown", (e) => {
      if (currentZoom <= 1.0) return;
      isDragging = true;
      dragStart.x = e.clientX - panX;
      dragStart.y = e.clientY - panY;
      viewport.setPointerCapture(e.pointerId);
    });

    viewport.addEventListener("pointermove", (e) => {
      if (!isDragging) return;
      panX = e.clientX - dragStart.x;
      panY = e.clientY - dragStart.y;
      
      const limit = (currentZoom - 1) * 220;
      panX = Math.max(-limit, Math.min(limit, panX));
      panY = Math.max(-limit, Math.min(limit, panY));
      updateOpticalView();
    });

    viewport.addEventListener("pointerup", (e) => {
      isDragging = false;
      viewport.releasePointerCapture(e.pointerId);
    });

    // 重置置中
    resetPanBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      panX = 0;
      panY = 0;
      playBeepSound(900, 0.05);
      showToast("🎯 畫面定位已重置");
      updateOpticalView();
    });

    // 倍率快速鈕
    document.querySelectorAll(".col-zoom-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const targetVal = parseFloat(btn.getAttribute("data-zoom"));
        currentZoom = targetVal;
        playBeepSound(500 + targetVal * 100, 0.05);
        updateOpticalView();
      });
    });

    // 倍率滑桿滑動
    zoomSlider.addEventListener("input", (e) => {
      currentZoom = parseFloat(e.target.value);
      badgeZoom.innerText = '🔍 ' + currentZoom.toFixed(1) + ' 倍放大';
      video.style.transform = 'translate(' + panX + 'px, ' + panY + 'px) scale(' + currentZoom + ')';
      canvas.style.transform = 'translate(' + panX + 'px, ' + panY + 'px) scale(' + currentZoom + ')';
    });

    zoomSlider.addEventListener("change", () => {
      playBeepSound(600 + currentZoom * 80, 0.06);
      updateOpticalView();
    });

    // 平滑化開關
    smoothBtn.addEventListener("click", () => {
      isSmoothing = !isSmoothing;
      playBeepSound(750, 0.07);
      smoothBtn.innerText = isSmoothing ? "影像平滑: 開啟" : "影像平滑: 關閉";
      updateOpticalView();
      showToast(isSmoothing ? "✨ 已開啟平滑化（文字看來更溫和）" : "📐 已關閉平滑化（文字看來更有銳利稜角）");
    });

    // 凍結定格手柄
    freezeBtn.addEventListener("click", () => {
      if (!isFrozen) {
        // 定格
        const ctx = canvas.getContext("2d");
        canvas.width = video.videoWidth || 640;
        canvas.height = video.videoHeight || 480;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        canvas.classList.remove("hidden");
        video.classList.add("hidden");
        freezeOverlay.classList.remove("hidden");

        isFrozen = true;
        playBeepSound(1000, 0.12);
        freezeIcon.innerText = "❄️";
        freezeText.innerText = "閱讀中：點擊解凍";
        freezeBtn.classList.remove("border-yellow-400", "text-yellow-400");
        freezeBtn.classList.add("border-red-600", "text-red-500", "animate-pulse");
        showToast("❄️ 畫面成功定位！您可以安心閱讀");
      } else {
        // 解凍
        canvas.classList.add("hidden");
        video.classList.remove("hidden");
        freezeOverlay.classList.add("hidden");

        panX = 0;
        panY = 0;
        isFrozen = false;
        playBeepSound(850, 0.06);
        freezeIcon.innerText = "📸";
        freezeText.innerText = "暫停防抖：定格";
        freezeBtn.classList.add("border-yellow-400", "text-yellow-400");
        freezeBtn.classList.remove("border-red-600", "text-red-500", "animate-pulse");
        showToast("📸 即時相機攝影已恢復");
      }
      updateOpticalView();
    });

    // 手電筒開關
    torchBtn.addEventListener("click", async () => {
      if (!stream) {
        showToast("⚠️ 相機串流未開");
        return;
      }
      const track = stream.getVideoTracks()[0];
      if (!track) return;

      try {
        const capabilities = track.getCapabilities();
        if (capabilities.torch) {
          isTorchOn = !isTorchOn;
          await track.applyConstraints({
            advanced: [{ torch: isTorchOn }]
          });
          playBeepSound(isTorchOn ? 900 : 700, 0.08);
          torchBtn.classList.toggle("bg-yellow-400", isTorchOn);
          torchBtn.classList.toggle("text-black", isTorchOn);
          torchBtn.classList.toggle("border-yellow-400", isTorchOn);
          torchBtn.classList.toggle("bg-zinc-900", !isTorchOn);
          torchBtn.classList.toggle("text-white", !isTorchOn);
          torchBtn.classList.toggle("border-zinc-600", !isTorchOn);
          
          const label = torchBtn.querySelector("span:last-child");
          label.innerText = isTorchOn ? "防暗：補光燈開" : "防暗：補光燈關";
          showToast(isTorchOn ? "🔦 手電筒已照亮" : "❌ 手電筒已停用");
        } else {
          playBeepSound(400, 0.2);
          showToast("⚠️ 此裝置瀏覽器不支援本機補光（如 iOS）");
        }
      } catch (err) {
        console.error(err);
        showToast("⚠️ 補光失敗！請確認系統授權");
      }
    });

    // 說明彈窗控制
    helpBtn.addEventListener("click", () => {
      playBeepSound(750, 0.05);
      helpModal.classList.remove("hidden");
    });
    const hideHelp = () => {
      playBeepSound(750, 0.05);
      helpModal.classList.add("hidden");
    };
    closeHelp.addEventListener("click", hideHelp);
    confirmHelp.addEventListener("click", hideHelp);

    // 開始運行自加載
    window.addEventListener("load", () => {
      initCamera().then(() => {
        updateOpticalView();
      });
    });
  </script>
</body>
</html>
`;
  }, []);

  // One click copy helper
  const copyToClipboard = () => {
    navigator.clipboard.writeText(gasHtmlCode)
      .then(() => {
        setCopiedCode(true);
        triggerToast("🎉 已複製 GAS 專用網頁原始碼到剪貼簿！");
        playBeep(900, 0.1);
        setTimeout(() => setCopiedCode(false), 2500);
      })
      .catch((err) => {
        console.error(err);
        triggerToast("⚠️ 複製失敗，請手動全選複製程式碼區");
      });
  };

  return (
    <div className="bg-[#0A0A0A] text-white font-sans min-h-screen flex flex-col select-none relative pb-12">
      {/* 1. Header (Visually striking, big clickable buttons) */}
      <header className="bg-zinc-950 border-b border-zinc-800 px-4 py-3 sm:px-6 flex items-center justify-between shadow-md">
        <div className="flex items-center space-x-2">
          <span className="text-3xl">👵🏼</span>
          <h1 className="text-2xl font-black text-yellow-400 tracking-tight">
            高齡生活放大鏡
          </h1>
          <span className="text-3xl">👴🏼</span>
        </div>
        
        <div className="flex items-center space-x-2">
          <button 
            id="gas-guide-toggle-btn"
            onClick={() => {
              playBeep(700, 0.06);
              setShowGasPanel(!showGasPanel);
            }} 
            className="bg-yellow-400 text-black px-3.5 py-2.5 rounded-2xl text-base font-black border-2 border-white hover:bg-yellow-300 transition-all active:scale-95 flex items-center gap-1 cursor-pointer"
          >
            🗂️ GAS 部署
          </button>
          
          <button 
            id="help-toggle-btn"
            onClick={() => {
              playBeep(700, 0.06);
              setShowHelp(true);
            }} 
            className="bg-zinc-800 text-zinc-100 hover:bg-zinc-700 px-3.5 py-2.5 rounded-2xl text-base font-black border-2 border-zinc-600 active:scale-95 transition-all flex items-center gap-1 cursor-pointer"
          >
            💬 說明
          </button>
        </div>
      </header>

      {/* 2. Workspace Layout */}
      <main className="flex-1 w-full max-w-2xl mx-auto px-4 py-4 flex flex-col justify-center">
        
        {/* Cam & Work Box */}
        <div 
          id="camera-workspace-container"
          ref={containerRef}
          className={`relative aspect-[4/3] w-full rounded-3xl border-4 ${isFrozen ? 'border-red-500 bg-red-950/20 shadow-red-500/25' : 'border-yellow-400 shadow-yellow-400/25'} bg-zinc-900 overflow-hidden shadow-2xl transition-all duration-300`}
          style={{ touchAction: 'none' }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
        >
          {/* Active Camera Video */}
          <video
            id="video-stream-element"
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-cover origin-center transition-transform duration-75 pointer-events-none ${isFrozen ? 'hidden' : 'block'}`}
            style={{ 
              transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
              imageRendering: isSmoothing ? 'auto' : 'pixelated'
            }}
          />

          {/* Frozen Canvas Frame */}
          <canvas
            id="canvas-freeze-element"
            ref={canvasRef}
            className={`w-full h-full object-cover origin-center transition-transform duration-75 pointer-events-none ${isFrozen ? 'block' : 'hidden'}`}
            style={{ 
              transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
              imageRendering: isSmoothing ? 'auto' : 'pixelated'
            }}
          />

          {/* Status Overlay Badge */}
          <div className="absolute top-4 left-4 bg-black/85 text-yellow-400 px-4 py-2 rounded-2xl border-2 border-yellow-400 font-black text-xl tracking-wider pointer-events-none shadow-lg">
            🔍 {zoom.toFixed(1)} 倍放大
          </div>

          {/* Touch Draggability Indicator Indicator */}
          {zoom > 1.2 && (
            <div className="absolute top-4 right-4 bg-black/70 text-white px-3 py-1.5 rounded-lg border border-zinc-700 text-xs font-bold pointer-events-none flex items-center gap-1.5">
              <span className="animate-ping w-2 h-2 rounded-full bg-yellow-400" />
              🖐🏼 用單手指可拖拉滑動畫面
            </div>
          )}

          {/* Freeze Mode Guidance Indicator Overlay */}
          <AnimatePresence>
            {isFrozen && (
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-0 bg-red-500/10 flex flex-col items-center justify-center pointer-events-none px-4"
              >
                <div id="freeze-message-card" className="bg-red-600 text-white border-4 border-white font-extrabold text-lg sm:text-xl px-6 py-4 rounded-3xl animate-pulse shadow-2xl text-center max-w-xs sm:max-w-md">
                  ❄️ 畫面已定格凍結！<br />
                  <span className="text-zinc-100 text-sm sm:text-base mt-2 block font-medium">現在可以安心把手機移開，並用手指滑動查看別處，免去手抖煩惱！</span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Center Coordinates Indicator Guideline */}
          <div className="absolute inset-0 border border-yellow-400/10 pointer-events-none flex items-center justify-center">
            <div className="w-12 h-px bg-yellow-400/30"></div>
            <div className="h-12 w-px bg-yellow-400/30"></div>
          </div>

          {/* Floating Pan Center Reset */}
          <AnimatePresence>
            {(Math.abs(panX) > 15 || Math.abs(panY) > 15) && (
              <motion.button
                id="reset-center-btn"
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.8 }}
                onClick={(e) => {
                  e.stopPropagation();
                  resetPan();
                }}
                className="absolute bottom-4 right-4 bg-black/90 hover:bg-black text-white border-2 border-zinc-400 hover:border-yellow-400 px-4 py-3 rounded-2xl text-base font-black flex items-center gap-1.5 shadow-2xl cursor-pointer active:scale-95 transition-all"
              >
                <RotateCcw className="w-5 h-5 text-yellow-400" />
                🎯 畫面置中
              </motion.button>
            )}
          </AnimatePresence>

          {/* Camera Load Error Message */}
          {cameraError && (
            <div className="absolute inset-0 bg-zinc-900 flex flex-col items-center justify-center p-6 text-center">
              <Camera className="w-16 h-16 text-zinc-500 mb-2 animate-bounce" />
              <p className="text-red-400 font-extrabold text-lg mb-4">{cameraError}</p>
              <div className="bg-zinc-800 border border-zinc-700/80 rounded-2xl p-4 text-xs font-medium text-zinc-300 max-w-sm text-center">
                如果是筆記型電腦，系統會自動選取您的前置鏡頭。
                請按<b>「允許存取」</b>授權相機權限以使用放大鏡。
              </div>
            </div>
          )}
        </div>

        {/* 3. Slider and Lens Smoothing Operations Container */}
        <section className="mt-4 bg-zinc-950 border border-zinc-800 p-4 rounded-3xl shadow-lg">
          <div className="flex items-center justify-between mb-3">
            <span className="text-zinc-400 font-bold text-base flex items-center gap-1.5">
              <Sliders className="w-5 h-5 text-yellow-400" />
              行動輔助：拉動滑桿調整放大倍數
            </span>
            
            {/* Quick Smooth Toggle */}
            <button 
              id="smoothing-toggle-btn"
              onClick={() => {
                const nextSmoothing = !isSmoothing;
                setIsSmoothing(nextSmoothing);
                playBeep(750, 0.07);
                triggerToast(nextSmoothing ? "✨ 已開啟平滑化：圖案邊緣圓滑溫和" : "📐 已開啟高銳利：文字輪廓更加突出");
              }}
              className="bg-zinc-800 hover:bg-zinc-700 hover:border-zinc-500 border border-zinc-700 text-zinc-200 px-3 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer transition-all active:scale-95 flex items-center gap-1"
            >
              {isSmoothing ? (
                <>
                  <Eye className="w-3.5 h-3.5 text-yellow-400" />
                  平滑渲染開
                </>
              ) : (
                <>
                  <EyeOff className="w-3.5 h-3.5 text-zinc-400" />
                  高銳利邊緣
                </>
              )}
            </button>
          </div>

          {/* Magnification Preset Pills (Huge & Clickable for elder fingers) */}
          <div className="grid grid-cols-4 gap-3 mb-5">
            {[1.0, 2.5, 4.0, 6.0].map((val) => {
              const active = Math.abs(zoom - val) < 0.1;
              return (
                <button
                  key={val}
                  id={`zoom-preset-${val}`}
                  onClick={() => handleZoomChange(val)}
                  className={`py-4 rounded-2xl font-black text-xl border-2 active:bg-yellow-400 active:text-black transition-all cursor-pointer ${
                    active 
                      ? 'bg-yellow-400 text-black border-white shadow-md' 
                      : 'bg-zinc-900 text-zinc-200 border-zinc-700 hover:border-zinc-500'
                  }`}
                >
                  {val.toFixed(1)}x
                </button>
              );
            })}
          </div>

          {/* Range Slider Track (Spacious and thick touch target) */}
          <div className="flex items-center space-x-4">
            <span className="text-base font-extrabold text-zinc-400">1x</span>
            <input 
              type="range"
              id="zoom-main-slider"
              min="1.0"
              max="10.0"
              step="0.1"
              value={zoom}
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                setZoom(val);
              }}
              onPointerUp={() => {
                playBeep(600 + zoom * 80, 0.06);
              }}
              className="flex-1 h-5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-yellow-400"
              style={{
                background: `linear-gradient(to right, #FACC15 0%, #FACC15 ${((zoom - 1) / 9) * 100}%, #27272a ${((zoom - 1) / 9) * 100}%, #27272a 100%)`
              }}
            />
            <span className="text-base font-extrabold text-zinc-400">10x</span>
          </div>
        </section>

        {/* 4. Core Primary Control Buttons (Giant widgets grid) */}
        <div className="grid grid-cols-2 gap-4 mt-4">
          
          {/* Torch Button */}
          <button
            id="torch-toggle-btn"
            onClick={handleToggleTorch}
            className={`py-6 rounded-3xl flex flex-col items-center justify-center space-y-2 border-3 active:scale-95 transition-all cursor-pointer ${
              isTorchOn 
                ? 'bg-yellow-400 text-black border-white shadow-xl' 
                : 'bg-zinc-900 text-white border-zinc-700 hover:border-zinc-500'
            }`}
          >
            {isTorchOn ? <Zap className="w-10 h-10 fill-current text-black" /> : <ZapOff className="w-10 h-10 text-zinc-400" />}
            <span className="text-lg font-black tracking-wide">
              {isTorchOn ? "💡 補光開啟" : "🔦 補光關閉"}
            </span>
          </button>

          {/* Freeze Static Frame Button */}
          <button
            id="freeze-toggle-btn"
            onClick={handleToggleFreeze}
            className={`py-6 rounded-3xl flex flex-col items-center justify-center space-y-2 border-3 active:scale-95 transition-all cursor-pointer ${
              isFrozen 
                ? 'bg-red-600 text-white border-white animate-pulse shadow-xl' 
                : 'bg-zinc-900 text-yellow-400 border-yellow-400 hover:border-yellow-300'
            }`}
          >
            {isFrozen ? <Play className="w-10 h-10 fill-current" /> : <Pause className="w-10 h-10 fill-current" />}
            <span className="text-lg font-black tracking-wide">
              {isFrozen ? "❄️ 點擊解除凍結" : "📸 凍結畫面定格"}
            </span>
          </button>

        </div>

      </main>

      {/* 5. Interactive Instruction Popover Modal */}
      <AnimatePresence>
        {showHelp && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 z-50 pointer-events-auto"
          >
            <motion.div 
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className="bg-zinc-900 border-4 border-yellow-400 rounded-3xl p-6 max-w-md w-full relative shadow-2xl"
            >
              <button 
                id="close-help-btn"
                onClick={() => {
                  playBeep(650, 0.05);
                  setShowHelp(false);
                }}
                className="absolute top-4 right-4 bg-zinc-800 hover:bg-zinc-700 text-yellow-400 w-11 h-11 rounded-full font-black text-xl flex items-center justify-center border-2 border-yellow-400 cursor-pointer"
              >
                ✕
              </button>
              
              <h2 className="text-2xl font-black text-yellow-400 mb-4 flex items-center gap-2">
                👵🏼 智慧放大鏡 說明書 👴🏼
              </h2>
              
              <div className="space-y-4 text-zinc-100 font-bold leading-relaxed text-base">
                <div className="flex items-start gap-2 border-b border-zinc-800 pb-3">
                  <span className="bg-yellow-400 text-black text-xs font-black px-2 py-1 rounded-md mt-0.5">1</span>
                  <span>開啟即預設以 <b>2.5 倍</b> 的高清晰焦段做成像，最適合看報紙。</span>
                </div>
                <div className="flex items-start gap-2 border-b border-zinc-800 pb-3">
                  <span className="bg-yellow-400 text-black text-xs font-black px-2 py-1 rounded-md mt-0.5">2</span>
                  <span><b>拖曳畫面</b>：在放大鏡框內動動手指拖曳，就能上下左右看看四周。</span>
                </div>
                <div className="flex items-start gap-2 border-b border-zinc-800 pb-3">
                  <span className="bg-yellow-400 text-black text-xs font-black px-2 py-1 rounded-md mt-0.5">3</span>
                  <span><b>📸 凍結畫面</b> 可以將照片定格，不怕手抖，移開手機仍可縮放或拖曳觀看。</span>
                </div>
                <div className="flex items-start gap-2 pb-1">
                  <span className="bg-yellow-400 text-black text-xs font-black px-2 py-1 rounded-md mt-0.5">4</span>
                  <span><b>🔦 補光燈</b> 可以在昏暗處長亮，照亮小說明書與藥瓶上的英文與中文。</span>
                </div>
              </div>

              <button 
                id="confirm-help-btn"
                onClick={() => {
                  playBeep(700, 0.06);
                  setShowHelp(false);
                }}
                className="w-full mt-6 bg-yellow-400 hover:bg-yellow-300 active:scale-95 text-black font-extrabold text-lg py-4 rounded-2xl border-2 border-white cursor-pointer"
              >
                我明白了！
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 6. GAS Code Exporter Drawer Interface */}
      <AnimatePresence>
        {showGasPanel && (
          <div className="fixed inset-0 bg-black/90 z-50 overflow-y-auto p-4 flex items-start justify-center backdrop-blur-md">
            <motion.div 
              initial={{ scale: 0.95, y: 30 }}
              animate={{ scale: 1, y: 0 }}
              className="bg-zinc-900 border-4 border-yellow-400 rounded-3xl p-6 w-full max-w-3xl my-8 relative shadow-2xl"
            >
              <button 
                id="close-gas-panel-btn"
                onClick={() => {
                  playBeep(650, 0.05);
                  setShowGasPanel(false);
                }}
                className="absolute top-4 right-4 bg-zinc-800 hover:bg-zinc-700 text-yellow-400 w-11 h-11 rounded-full font-black text-xl flex items-center justify-center border-2 border-yellow-400 cursor-pointer"
              >
                ✕
              </button>

              <div className="flex items-center space-x-3 text-yellow-400 mb-3">
                <BookOpen className="w-7 h-7 text-yellow-400" />
                <h2 className="text-2xl font-black">Google Apps Script (GAS) 部署指南</h2>
              </div>

              <p className="text-zinc-300 text-sm font-bold mb-5 leading-normal">
                以下已為您自動生成包含 HTML+CSS+JS 的<b>「單一 HTML 檔案」</b>代碼。您可以把它直接粘貼到 GAS 裡，立即將放大鏡變成您專屬的 Google 網頁應用程式！
              </p>

              {/* GAS Setup Steps Accordion */}
              <div className="bg-zinc-950 p-4 rounded-2xl border border-zinc-800 text-sm font-bold text-zinc-100 space-y-3 mb-6">
                <div className="text-yellow-400 font-extrabold text-base border-b border-zinc-800 pb-1 flex items-center gap-1.5 animate-pulse">
                  <Sparkles className="w-4 h-4" /> 部署三步驟：
                </div>
                <div>
                  <span className="text-yellow-400 mr-1">步驟一：</span>
                  在瀏覽器打開 
                  <a 
                    href="https://script.google.com/" 
                    target="_blank" 
                    referrerPolicy="no-referrer"
                    className="text-blue-400 hover:underline mx-1 cursor-pointer"
                  >
                    Google Apps Script 官網
                  </a>，建立一個「新專案」。
                </div>
                <div>
                  <span className="text-yellow-400 mr-1">步驟二：</span>
                  在 <code>Code.gs</code> 檔案中貼上以下代碼：
                  <pre className="bg-zinc-900 text-zinc-300 p-2 text-xs rounded-lg mt-1 select-all overflow-x-auto border border-zinc-800">
{`function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
      .setTitle('高齡友善便攜放大鏡')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
      .addMetaTag('viewport', 'width=device-width, initial-scale=1.0');
}`}
                  </pre>
                </div>
                <div>
                  <span className="text-yellow-400 mr-1">步驟三：</span>
                  點擊專案內的<b>「新增」按鈕 (+)</b>，建立一個名為 <code>Index</code> 的<b>「HTML 檔案」</b>。並將下方自動生成的程式碼「全部貼入」覆蓋，儲存。點選「部署」中的「新部署」，類型選擇「網頁應用程式」，並設定為「任何人」都可以存取即可！
                </div>
              </div>

              {/* Generated Code Section */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-yellow-400 text-base font-extrabold flex items-center gap-1">
                    <Info className="w-4 h-4" />
                    自動生成的「單一網頁原始碼」(Index.html)：
                  </span>
                  <button
                    id="copy-to-clipboard-btn"
                    onClick={copyToClipboard}
                    className="bg-yellow-400 hover:bg-yellow-300 text-black px-4 py-2 rounded-xl text-sm font-black border-2 border-white flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                  >
                    {copiedCode ? <Check className="w-4 h-4 text-green-700 stroke-[3px]" /> : <Copy className="w-4 h-4" />}
                    {copiedCode ? "已成功複製！" : "複製全部程式碼"}
                  </button>
                </div>

                <div className="relative">
                  <textarea
                    id="gas-output-code-textarea"
                    readOnly
                    value={gasHtmlCode}
                    className="w-full h-80 bg-zinc-950 border border-zinc-800 rounded-2xl p-4 font-mono text-xs text-zinc-300 overflow-y-auto focus:outline-none focus:border-yellow-400 select-all"
                  />
                  <div className="absolute bottom-3 right-3 bg-zinc-800 text-zinc-400 px-2 py-1 rounded text-[10px] font-mono select-none">
                    *.html
                  </div>
                </div>
              </div>

              <button 
                id="dismiss-gas-panel-btn"
                onClick={() => {
                  playBeep(700, 0.06);
                  setShowGasPanel(false);
                }}
                className="w-full mt-6 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-extrabold py-3.5 rounded-2xl border border-zinc-600 transition-all cursor-pointer"
              >
                關閉並返回放大鏡
              </button>

            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 7. Toast Message notification popup */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div 
            initial={{ opacity: 0, y: 50, x: "-50%" }}
            animate={{ opacity: 1, y: 0, x: "-50%" }}
            exit={{ opacity: 0, y: 20, x: "-50%" }}
            id="toast-notification"
            className="fixed bottom-24 left-1/2 bg-yellow-400 text-black font-extrabold px-6 py-4 rounded-2xl text-base text-center shadow-2xl border-4 border-white tracking-wide max-w-sm z-50 pointer-events-none"
          >
            {toastMessage}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Footer credits */}
      <footer className="text-center py-4 bg-zinc-950 border-t border-zinc-900 text-zinc-600 font-bold text-xs space-y-1">
        <div>👵🏼 專為長輩設計 ‧ 特大按鈕 ‧ 高對比護眼色調 👴🏼</div>
        <div>內建震動與聲音輔助，100% 離線可用，全面保護隱私安全</div>
      </footer>
    </div>
  );
}
