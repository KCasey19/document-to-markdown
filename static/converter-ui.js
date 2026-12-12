export function initializeConverter(convertDocument) {
  const input = document.querySelector("#file");
  const drop = document.querySelector("#browse-files");
  const fileLabel = document.querySelector("#file-label");
  const status = document.querySelector("#status");
  const result = document.querySelector("#result");
  const saveButton = document.querySelector("#save-output");
  const saveHelp = document.querySelector("#save-help");
  const themeButton = document.querySelector("#theme");
  const themeColor = document.querySelector('meta[name="theme-color"]');
  const formats = new Set(input.accept.split(","));
  const maxBytes = 25 * 1024 * 1024;
  const isAppleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  if (isAppleMobile) {
    // JPEG and PNG enable iOS's photo actions. The generic data type keeps
    // documents and videos available in Files without adding a video camera action.
    input.accept = "image/jpeg,image/png,application/octet-stream";
  }

  function setTheme(theme) {
    document.documentElement.dataset.theme = theme;
    themeButton.textContent = theme === "dark" ? "Light mode" : "Dark mode";
    themeColor.content = theme === "dark" ? "#151b18" : "#f7f6f0";
  }

  try {
    if (localStorage.getItem("theme") === "light") setTheme("light");
  } catch {
    // The toggle still works when storage is blocked.
  }

  themeButton.addEventListener("click", () => {
    const theme = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    setTheme(theme);
    try {
      localStorage.setItem("theme", theme);
    } catch {
      // Keep the theme for the current page.
    }
  });

  function showStatus(message, error = false) {
    status.hidden = !message;
    status.textContent = message;
    status.classList.toggle("error", error);
  }

  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function canChooseDestination() {
    return window.self === window.top && typeof window.showSaveFilePicker === "function";
  }

  function chooseDestination(filename) {
    return window.showSaveFilePicker({
      suggestedName: filename,
      types: [{ description: "Markdown file", accept: { "text/markdown": [".md"] } }],
    });
  }

  async function saveToDestination(destination, output) {
    const writable = await destination.createWritable();
    await writable.write(output);
    await writable.close();
    document.querySelector("#output-name").textContent = destination.name;
    showStatus("Markdown saved.");
  }

  function offerSave(output) {
    const usePicker = canChooseDestination();
    const shareData = { files: [output] };
    const useShare = !usePicker && navigator.canShare?.(shareData);
    saveButton.textContent = usePicker || useShare ? "Choose where to save" : "Download Markdown";
    saveHelp.hidden = Boolean(usePicker || useShare);
    saveButton.hidden = false;
    showStatus(useShare ? "Choose where to save, then select Save to Files if available." : "");
    saveButton.onclick = async () => {
      saveButton.disabled = true;
      try {
        if (usePicker) {
          const destination = await chooseDestination(output.name);
          await saveToDestination(destination, output);
          saveButton.hidden = true;
        } else if (useShare) {
          await navigator.share(shareData);
        } else {
          download(output, output.name);
          showStatus("Download requested.");
        }
      } catch (error) {
        if (error.name === "AbortError") {
          showStatus("Save canceled. You can try again.");
        } else {
          showStatus("Could not save the file. Try again.", true);
        }
      } finally {
        saveButton.disabled = false;
      }
    };
  }

  async function convertFile(file) {
    if (drop.disabled || saveButton.disabled) return;
    result.hidden = true;
    saveButton.hidden = true;
    saveHelp.hidden = true;
    saveButton.onclick = null;
    const dot = file.name.lastIndexOf(".");
    const extension = dot > 0 ? file.name.slice(dot).toLowerCase() : "";
    if (!formats.has(extension)) {
      const message = [".heic", ".heif"].includes(extension)
        ? "Choose a JPEG or PNG photo."
        : "Choose a supported file type.";
      return showStatus(message, true);
    }
    if (file.size > maxBytes) return showStatus("Choose a file that is 25 MB or smaller.", true);
    if (file.size === 0) return showStatus("This file is empty. Choose another file.", true);

    drop.disabled = true;
    fileLabel.textContent = file.name;
    showStatus("");
    try {
      const filename = file.name.slice(0, dot) + ".md";
      let destination;
      if (canChooseDestination()) {
        try {
          destination = await chooseDestination(filename);
        } catch (error) {
          if (error.name !== "SecurityError") throw error;
          // The upload interaction may not grant activation. A direct click can retry.
        }
      }
      showStatus("Converting your document…");
      const converted = await convertDocument(file, extension, showStatus);
      const outputName = converted.filename || filename;
      const output = new File([converted.markdown], outputName, { type: "text/markdown" });
      document.querySelector("#output-name").textContent = destination?.name || outputName;
      document.querySelector("#preview").textContent = converted.markdown;
      result.hidden = false;

      if (destination) {
        try {
          await saveToDestination(destination, output);
        } catch {
          offerSave(output);
          showStatus("Could not save the file. Choose where to save to try again.", true);
        }
      } else {
        offerSave(output);
      }
    } catch (error) {
      if (error.name === "AbortError" && result.hidden) {
        showStatus("Save canceled. Choose a file to try again.");
      } else if (!result.hidden) {
        showStatus("Could not save the file. Choose it again to retry.", true);
      } else {
        if (!error.userMessage) console.error("Conversion failed:", error);
        showStatus(error.userMessage || "The converter could not complete the request. Try again.", true);
      }
    } finally {
      drop.disabled = false;
      fileLabel.textContent = "Drop a file here";
    }
  }

  drop.addEventListener("click", () => input.click());
  input.addEventListener("change", () => {
    const file = input.files[0];
    input.value = "";
    if (file) convertFile(file);
  });

  drop.addEventListener("dragover", (event) => {
    event.preventDefault();
    if (!drop.disabled) drop.classList.add("dragging");
  });
  drop.addEventListener("dragleave", () => drop.classList.remove("dragging"));
  drop.addEventListener("drop", (event) => {
    event.preventDefault();
    drop.classList.remove("dragging");
    if (drop.disabled || !event.dataTransfer.files.length) return;
    if (event.dataTransfer.files.length > 1) {
      showStatus("Drop one file at a time.", true);
      return;
    }
    convertFile(event.dataTransfer.files[0]);
  });
}
