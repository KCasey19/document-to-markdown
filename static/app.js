const input = document.querySelector("#file");
const drop = document.querySelector("#browse-files");
const uploadSource = document.querySelector("#upload-source");
const touchDevice = window.matchMedia("(hover: none) and (pointer: coarse)");
const fileLabel = document.querySelector("#file-label");
const status = document.querySelector("#status");
const result = document.querySelector("#result");
const themeButton = document.querySelector("#theme");
const themeColor = document.querySelector('meta[name="theme-color"]');
const formats = new Set(input.accept.split(","));
const maxBytes = 25 * 1024 * 1024;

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

async function chooseDestination(filename) {
  if (window.self !== window.top || typeof window.showSaveFilePicker !== "function") {
    return undefined;
  }
  try {
    return await window.showSaveFilePicker({
      suggestedName: filename,
      types: [{ description: "Markdown file", accept: { "text/markdown": [".md"] } }],
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    // File selection and drop events may lack the activation the picker requires.
    return undefined;
  }
}

async function convertFile(file, fromPhotoPicker = false) {
  if (drop.disabled) return;
  result.hidden = true;
  const dot = file.name.lastIndexOf(".");
  const extension = dot > 0 ? file.name.slice(dot).toLowerCase() : "";
  if (!formats.has(extension)) {
    const message = fromPhotoPicker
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
    // Ask before the network request while the upload interaction may still activate the page.
    const destination = await chooseDestination(file.name.slice(0, dot) + ".md");
    showStatus("Converting your document…");
    const formData = new FormData();
    formData.append("file", file);
    const response = await fetch("/convert", { method: "POST", body: formData });
    const body = await response.json();
    if (!response.ok) return showStatus(body.error || "Conversion failed. Try again.", true);

    const blob = new Blob([body.markdown], { type: "text/markdown;charset=utf-8" });
    document.querySelector("#output-name").textContent = destination?.name || body.filename;
    document.querySelector("#preview").textContent = body.markdown;
    result.hidden = false;

    if (destination) {
      const writable = await destination.createWritable();
      await writable.write(blob);
      await writable.close();
      showStatus("Markdown saved.");
    } else {
      download(blob, body.filename);
      showStatus("Download requested.");
    }
  } catch (error) {
    if (error.name === "AbortError" && result.hidden) {
      showStatus("Save canceled. Choose a file to try again.");
    } else if (!result.hidden) {
      showStatus("Could not save the file. Choose it again to retry.", true);
    } else {
      showStatus("The converter could not complete the request. Try again.", true);
    }
  } finally {
    drop.disabled = false;
    fileLabel.textContent = "Drop a file here";
  }
}

drop.addEventListener("click", () => {
  if (touchDevice.matches && typeof uploadSource.showModal === "function") {
    uploadSource.showModal();
  } else {
    input.click();
  }
});

for (const option of uploadSource.querySelectorAll("[data-picker]")) {
  const picker = document.getElementById(option.dataset.picker);
  option.addEventListener("click", () => {
    uploadSource.close();
    picker.click();
  });
  picker.addEventListener("change", () => {
    const file = picker.files[0];
    picker.value = "";
    if (file) convertFile(file, picker !== input);
  });
}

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
