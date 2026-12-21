(() => {
  const MAX_IMAGES = 10;
  const MAX_FILE_BYTES = 10 * 1024 * 1024;
  const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

  const uploadView = document.getElementById("upload-view");
  const viewerView = document.getElementById("viewer-view");

  const dropZone = document.getElementById("drop-zone");
  const fileInput = document.getElementById("file-input");
  const selectionHeader = document.getElementById("selection-header");
  const selectionCount = document.getElementById("selection-count");
  const clearBtn = document.getElementById("clear-btn");
  const previewGrid = document.getElementById("preview-grid");
  const uploadBtn = document.getElementById("upload-btn");
  const uploadError = document.getElementById("upload-error");
  const shareBox = document.getElementById("share-box");
  const shareUrlInput = document.getElementById("share-url-input");
  const copyBtn = document.getElementById("copy-btn");
  const openLinkBtn = document.getElementById("open-link-btn");
  const newUploadBtn = document.getElementById("new-upload-btn");

  const viewerLoading = document.getElementById("viewer-loading");
  const viewerExpired = document.getElementById("viewer-expired");
  const viewerContent = document.getElementById("viewer-content");
  const viewerCount = document.getElementById("viewer-count");
  const viewerTimer = document.getElementById("viewer-timer");
  const viewerCopyBtn = document.getElementById("viewer-copy-btn");
  const viewerDeleteBtn = document.getElementById("viewer-delete-btn");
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
  let viewerImages = [];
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

  function copyText(text) {
    navigator.clipboard
      .writeText(text)
      .then(() => showToast("Link copied!"))
      .catch(() => showToast("Select and copy the link manually"));
  }

  // ================= UPLOAD VIEW =================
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
    selectionCount.textContent = `${count} / ${MAX_IMAGES} selected`;
    uploadBtn.disabled = count === 0;
  }

  function addFiles(fileList) {
    showError("");
    shareBox.classList.add("hidden");
    const files = Array.from(fileList || []);
    for (const file of files) {
      if (selectedFiles.length >= MAX_IMAGES) {
        showError(`Maximum ${MAX_IMAGES} images allowed per link.`);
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

  clearBtn.addEventListener("click", () => {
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

      const fullUrl = `${location.origin}${data.url}`;
      shareUrlInput.value = fullUrl;
      openLinkBtn.href = data.url;
      shareBox.classList.remove("hidden");

      selectedFiles.forEach((item) => URL.revokeObjectURL(item.previewUrl));
      selectedFiles = [];
      renderPreviews();
      showToast("Link created!");
    } catch (err) {
      showError(err.message || "Could not upload images.");
    } finally {
      uploadBtn.textContent = "Upload & Get 1-Hour Link";
      uploadBtn.disabled = selectedFiles.length === 0;
    }
  });

  copyBtn.addEventListener("click", () => copyText(shareUrlInput.value));
  newUploadBtn.addEventListener("click", () => {
    shareBox.classList.add("hidden");
    showError("");
  });

  // ================= VIEWER VIEW =================
  function openLightbox(idx) {
    lightboxIndex = idx;
    updateLightbox();
    lightbox.classList.remove("hidden");
  }

  function updateLightbox() {
    const img = viewerImages[lightboxIndex];
    if (!img) return;
    lightboxImg.src = img.url;
    lightboxDownload.href = img.downloadUrl;
    lightboxDownload.download = img.name;
    lightboxCounter.textContent = `${lightboxIndex + 1} / ${viewerImages.length}`;
    const multi = viewerImages.length > 1;
    lightboxPrev.classList.toggle("hidden", !multi);
    lightboxNext.classList.toggle("hidden", !multi);
  }

  lightboxClose.addEventListener("click", () => lightbox.classList.add("hidden"));
  lightboxPrev.addEventListener("click", () => {
    lightboxIndex = (lightboxIndex - 1 + viewerImages.length) % viewerImages.length;
    updateLightbox();
  });
  lightboxNext.addEventListener("click", () => {
    lightboxIndex = (lightboxIndex + 1) % viewerImages.length;
    updateLightbox();
  });
  document.addEventListener("keydown", (e) => {
    if (lightbox.classList.contains("hidden")) return;
    if (e.key === "Escape") lightbox.classList.add("hidden");
    if (e.key === "ArrowLeft") lightboxPrev.click();
    if (e.key === "ArrowRight") lightboxNext.click();
  });

  async function loadAlbum(albumId) {
    uploadView.classList.add("hidden");
    viewerView.classList.remove("hidden");
    viewerLoading.classList.remove("hidden");
    viewerExpired.classList.add("hidden");
    viewerContent.classList.add("hidden");

    try {
      const resp = await fetch(`/api/album/${encodeURIComponent(albumId)}`);
      if (!resp.ok) {
        viewerLoading.classList.add("hidden");
        viewerExpired.classList.remove("hidden");
        return;
      }
      const data = await resp.json();
      viewerImages = data.images || [];
      viewerCount.textContent = `${viewerImages.length} ${viewerImages.length === 1 ? "image" : "images"}`;

      galleryGrid.innerHTML = "";
      viewerImages.forEach((img, idx) => {
        const card = document.createElement("div");
        card.className = "gallery-card";

        const el = document.createElement("img");
        el.src = img.url;
        el.alt = img.name;
        el.loading = "lazy";
        el.addEventListener("click", () => openLightbox(idx));

        const footer = document.createElement("div");
        footer.className = "gallery-card-footer";
        const nameSpan = document.createElement("span");
        nameSpan.className = "gallery-card-name";
        nameSpan.textContent = `${img.name} (${formatSize(img.size)})`;
        const dl = document.createElement("a");
        dl.href = img.downloadUrl;
        dl.download = img.name;
        dl.textContent = "⬇";
        dl.style.color = "#fff";
        dl.style.textDecoration = "none";
        dl.title = "Download";

        footer.appendChild(nameSpan);
        footer.appendChild(dl);
        card.appendChild(el);
        card.appendChild(footer);
        galleryGrid.appendChild(card);
      });

      const updateTimer = () => {
        const remaining = data.expiresAt - Date.now();
        if (remaining <= 0) {
          clearInterval(countdownInterval);
          lightbox.classList.add("hidden");
          viewerContent.classList.add("hidden");
          viewerExpired.classList.remove("hidden");
          return;
        }
        viewerTimer.textContent = `Expires in ${formatRemaining(remaining)}`;
      };
      updateTimer();
      clearInterval(countdownInterval);
      countdownInterval = setInterval(updateTimer, 1000);

      viewerCopyBtn.onclick = () => copyText(location.href);
      viewerDeleteBtn.onclick = async () => {
        if (!confirm("Delete these images immediately for everyone?")) return;
        await fetch(`/api/album/${encodeURIComponent(albumId)}`, { method: "DELETE" });
        clearInterval(countdownInterval);
        viewerContent.classList.add("hidden");
        viewerExpired.classList.remove("hidden");
        showToast("Deleted!");
      };

      viewerLoading.classList.add("hidden");
      viewerContent.classList.remove("hidden");
    } catch {
      viewerLoading.classList.add("hidden");
      viewerExpired.classList.remove("hidden");
    }
  }

  // Router
  const match = location.pathname.match(/^\/s\/([a-zA-Z0-9_-]+)$/);
  if (match) {
    loadAlbum(match[1]);
  }
})();
