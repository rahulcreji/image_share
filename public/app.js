(() => {
  const MAX_IMAGES_PER_UPLOAD = 10;
  const MAX_FILE_BYTES = 10 * 1024 * 1024;
  const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

  const dropZone = document.getElementById("drop-zone");
  const fileInput = document.getElementById("file-input");
  const selectionHeader = document.getElementById("selection-header");
  const selectionCount = document.getElementById("selection-count");
  const clearSelectionBtn = document.getElementById("clear-selection-btn");
  const previewGrid = document.getElementById("preview-grid");
  const uploadBtn = document.getElementById("upload-btn");
  const uploadError = document.getElementById("upload-error");

  const galleryCount = document.getElementById("gallery-count");
  const refreshBtn = document.getElementById("refresh-btn");
  const clearAllBtn = document.getElementById("clear-all-btn");
  const galleryLoading = document.getElementById("gallery-loading");
  const galleryEmpty = document.getElementById("gallery-empty");
  const galleryGrid = document.getElementById("gallery-grid");

  const lightbox = document.getElementById("lightbox");
  const lightboxCounter = document.getElementById("lightbox-counter");
  const lightboxImg = document.getElementById("lightbox-img");
  const lightboxDownload = document.getElementById("lightbox-download");
  const lightboxClose = document.getElementById("lightbox-close");
  const lightboxPrev = document.getElementById("lightbox-prev");
  const lightboxNext = document.getElementById("lightbox-next");
  const toastEl = document.getElementById("toast");

  let selectedFiles = [];
  let galleryImages = [];
  let lightboxIndex = 0;
  let countdownInterval = null;
  let toastTimer = null;

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 2200);
  }

  function showError(msg) {
    if (!msg) {
      uploadError.classList.add("hidden");
      uploadError.textContent = "";
      return;
    }
    uploadError.textContent = msg;
    uploadError.classList.remove("hidden");
  }

  function formatSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function formatRemaining(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  // ================= UPLOAD SELECTION =================
  function renderPreviews() {
    previewGrid.innerHTML = "";
    selectedFiles.forEach((item, idx) => {
      const card = document.createElement("div");
      card.className = "preview-item";
      const img = document.createElement("img");
      img.src = item.previewUrl;
      img.alt = item.file.name;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "remove-btn";
      btn.textContent = "×";
      btn.title = "Remove";
      btn.addEventListener("click", () => {
        URL.revokeObjectURL(item.previewUrl);
        selectedFiles.splice(idx, 1);
        renderPreviews();
      });
      card.appendChild(img);
      card.appendChild(btn);
      previewGrid.appendChild(card);
    });

    const count = selectedFiles.length;
    selectionHeader.classList.toggle("hidden", count === 0);
    previewGrid.classList.toggle("hidden", count === 0);
    uploadBtn.classList.toggle("hidden", count === 0);
    selectionCount.textContent = `${count} / ${MAX_IMAGES_PER_UPLOAD} selected`;
    uploadBtn.textContent = count > 1 ? `Upload ${count} Images` : "Upload Image";
  }

  function addFiles(fileList) {
    showError("");
    const files = Array.from(fileList || []);
    for (const file of files) {
      if (selectedFiles.length >= MAX_IMAGES_PER_UPLOAD) {
        showError(`Maximum ${MAX_IMAGES_PER_UPLOAD} images per upload batch.`);
        break;
      }
      if (!ALLOWED.has(file.type)) {
        showError(`Skipped "${file.name}" — only JPG, PNG, WebP, and GIF are supported.`);
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        showError(`Skipped "${file.name}" — exceeds 10 MB limit.`);
        continue;
      }
      selectedFiles.push({ file, previewUrl: URL.createObjectURL(file) });
    }
    renderPreviews();
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || "");
        const comma = res.indexOf(",");
        resolve(comma >= 0 ? res.slice(comma + 1) : res);
      };
      reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
      reader.readAsDataURL(file);
    });
  }

  dropZone.addEventListener("click", () => fileInput.click());
  dropZone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fileInput.click();
    }
  });
  fileInput.addEventListener("change", () => {
    addFiles(fileInput.files);
    fileInput.value = "";
  });

  ["dragenter", "dragover"].forEach((evt) => {
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropZone.classList.add("dragover");
    });
  });
  ["dragleave", "drop"].forEach((evt) => {
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropZone.classList.remove("dragover");
    });
  });
  dropZone.addEventListener("drop", (e) => {
    addFiles(e.dataTransfer?.files);
  });

  clearSelectionBtn.addEventListener("click", () => {
    selectedFiles.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    selectedFiles = [];
    renderPreviews();
    showError("");
  });

  uploadBtn.addEventListener("click", async () => {
    if (selectedFiles.length === 0) return;
    showError("");
    uploadBtn.disabled = true;
    uploadBtn.textContent = "Uploading…";

    try {
      const images = [];
      for (const item of selectedFiles) {
        const dataBase64 = await fileToBase64(item.file);
        images.push({
          name: item.file.name,
          mime: item.file.type,
          dataBase64,
        });
      }

      const resp = await fetch("/api/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ images }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || "Upload failed.");
      }

      selectedFiles.forEach((item) => URL.revokeObjectURL(item.previewUrl));
      selectedFiles = [];
      renderPreviews();
      renderGallery(data.images || []);
      showToast(`Uploaded ${data.uploaded} ${data.uploaded === 1 ? "image" : "images"}!`);
    } catch (err) {
      showError(err.message || "Could not upload images.");
    } finally {
      uploadBtn.disabled = false;
      renderPreviews();
    }
  });

  // ================= SHARED GALLERY =================
  function renderGallery(images) {
    galleryImages = images;
    galleryLoading.classList.add("hidden");

    const count = galleryImages.length;
    galleryCount.textContent = `${count} ${count === 1 ? "image" : "images"}`;
    galleryEmpty.classList.toggle("hidden", count > 0);
    clearAllBtn.classList.toggle("hidden", count === 0);

    galleryGrid.innerHTML = "";
    galleryImages.forEach((img, idx) => {
      const card = document.createElement("div");
      card.className = "gallery-card";

      const el = document.createElement("img");
      el.src = img.url;
      el.alt = img.name;
      el.loading = "lazy";
      el.addEventListener("click", () => openLightbox(idx));

      const footer = document.createElement("div");
      footer.className = "gallery-card-footer";

      const meta = document.createElement("div");
      meta.className = "gallery-card-meta";
      const nameSpan = document.createElement("span");
      nameSpan.className = "gallery-card-name";
      nameSpan.textContent = `${img.name} (${formatSize(img.size)})`;
      const timerSpan = document.createElement("span");
      timerSpan.className = "gallery-card-timer";
      timerSpan.dataset.expires = String(img.expiresAt);
      timerSpan.textContent = `Expires in ${formatRemaining(img.expiresAt - Date.now())}`;
      meta.appendChild(nameSpan);
      meta.appendChild(timerSpan);

      const btns = document.createElement("div");
      btns.className = "gallery-card-btns";

      const dl = document.createElement("a");
      dl.className = "card-icon-btn";
      dl.href = img.downloadUrl;
      dl.download = img.name;
      dl.textContent = "⬇";
      dl.title = "Download";

      const del = document.createElement("button");
      del.type = "button";
      del.className = "card-icon-btn del";
      del.textContent = "🗑";
      del.title = "Delete image";
      del.addEventListener("click", async (e) => {
        e.stopPropagation();
        await fetch(`/api/image/${encodeURIComponent(img.id)}`, { method: "DELETE" });
        await loadImages();
        showToast("Image deleted");
      });

      btns.appendChild(dl);
      btns.appendChild(del);

      footer.appendChild(meta);
      footer.appendChild(btns);
      card.appendChild(el);
      card.appendChild(footer);
      galleryGrid.appendChild(card);
    });

    startCountdownLoop();
  }

  function startCountdownLoop() {
    clearInterval(countdownInterval);
    if (galleryImages.length === 0) return;
    countdownInterval = setInterval(() => {
      const now = Date.now();
      let anyExpired = false;
      document.querySelectorAll(".gallery-card-timer").forEach((el) => {
        const exp = Number(el.dataset.expires);
        const rem = exp - now;
        if (rem <= 0) {
          anyExpired = true;
        } else {
          el.textContent = `Expires in ${formatRemaining(rem)}`;
        }
      });
      if (anyExpired) {
        loadImages();
      }
    }, 1000);
  }

  async function loadImages() {
    try {
      const resp = await fetch("/api/images", { cache: "no-store" });
      if (!resp.ok) throw new Error("Failed to load");
      const data = await resp.json();
      renderGallery(data.images || []);
    } catch {
      galleryLoading.classList.add("hidden");
      showToast("Could not refresh images");
    }
  }

  refreshBtn.addEventListener("click", async () => {
    refreshBtn.textContent = "↻ Refreshing…";
    await loadImages();
    refreshBtn.textContent = "↻ Refresh";
    showToast("Refreshed!");
  });

  clearAllBtn.addEventListener("click", async () => {
    if (!confirm("Delete all uploaded images for everyone?")) return;
    await fetch("/api/images", { method: "DELETE" });
    await loadImages();
    showToast("All images cleared");
  });

  // ================= LIGHTBOX =================
  function openLightbox(idx) {
    lightboxIndex = idx;
    updateLightbox();
    lightbox.classList.remove("hidden");
  }

  function updateLightbox() {
    const img = galleryImages[lightboxIndex];
    if (!img) return;
    lightboxImg.src = img.url;
    lightboxDownload.href = img.downloadUrl;
    lightboxDownload.download = img.name;
    lightboxCounter.textContent = `${lightboxIndex + 1} / ${galleryImages.length}`;
    const multi = galleryImages.length > 1;
    lightboxPrev.classList.toggle("hidden", !multi);
    lightboxNext.classList.toggle("hidden", !multi);
  }

  lightboxClose.addEventListener("click", () => lightbox.classList.add("hidden"));
  lightboxPrev.addEventListener("click", () => {
    lightboxIndex = (lightboxIndex - 1 + galleryImages.length) % galleryImages.length;
    updateLightbox();
  });
  lightboxNext.addEventListener("click", () => {
    lightboxIndex = (lightboxIndex + 1) % galleryImages.length;
    updateLightbox();
  });
  document.addEventListener("keydown", (e) => {
    if (lightbox.classList.contains("hidden")) return;
    if (e.key === "Escape") lightbox.classList.add("hidden");
    if (e.key === "ArrowLeft") lightboxPrev.click();
    if (e.key === "ArrowRight") lightboxNext.click();
  });

  // Initial load
  loadImages();
})();
