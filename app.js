const STORAGE_KEY = "little-things-moodboard-v1";
const themes = {
  cream: { page: "#f7f5ef", accent: "#9180a7" },
  pink: { page: "#f6e8e7", accent: "#a66f78" },
  blue: { page: "#e9f0f3", accent: "#66869b" },
  green: { page: "#edf0e7", accent: "#71836b" },
  lavender: { page: "#eee8f5", accent: "#826b9b" },
  butter: { page: "#f5efd9", accent: "#a07c3f" },
  peach: { page: "#f5e6dc", accent: "#a66f57" },
  clay: { page: "#efe2dc", accent: "#986b5b" }
};
const starterItems = [
  { id: "photo-1", type: "image", src: "assets/sunrise.svg", caption: "slow mornings, always" },
  { id: "note-1", type: "note", text: "A little house by the sea. Bare feet, open windows, nowhere to be.", author: "Jamie", color: "lilac" },
  { id: "photo-2", type: "image", src: "assets/coast.svg", caption: "somewhere in the Italian sun" },
  { id: "note-2", type: "note", text: "Farmers market flowers for the kitchen table 🌼", author: "Mia", color: "yellow" },
  { id: "photo-3", type: "image", src: "assets/flowers.svg", caption: "the prettiest little bouquet" },
  { id: "note-3", type: "note", text: "Our annual girls trip, but make it a whole week this time?", author: "Alex", color: "green" }
];
const board = document.querySelector("#moodboard");
const count = document.querySelector("#item-count");
const toast = document.querySelector("#toast");
const dialog = document.querySelector("#note-dialog");
let toastTimer;
let items = loadItems();

function loadItems() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return Array.isArray(saved) ? saved : starterItems;
  } catch (error) {
    console.warn("Couldn't load the saved moodboard.", error);
    return starterItems;
  }
}

function saveItems() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    document.querySelector(".saved-status").innerHTML = '<span class="status-dot"></span> Saved on this device';
  } catch (error) {
    document.querySelector(".saved-status").innerHTML = '<span class="status-dot status-dot-error"></span> Could not save';
    showToast("This browser is out of storage space. Try a smaller photo.");
    console.error("Couldn't save the moodboard.", error);
  }
}

function createCard(item) {
  const card = document.createElement("article");
  card.className = `mood-card ${item.type === "note" ? `note-card note-${item.color || "lilac"}` : "photo-card"}`;
  card.dataset.id = item.id;
  card.draggable = true;

  const remove = document.createElement("button");
  remove.className = "card-delete";
  remove.type = "button";
  remove.setAttribute("aria-label", "Remove item");
  remove.textContent = "×";
  remove.addEventListener("click", () => {
    items = items.filter(({ id }) => id !== item.id);
    saveItems();
    render();
  });
  card.append(remove);

  if (item.type === "image") {
    const wrap = document.createElement("div");
    wrap.className = "photo-wrap";
    const image = document.createElement("img");
    image.src = item.src;
    image.alt = item.caption || "A photo on the moodboard";
    image.loading = "lazy";
    wrap.append(image);
    card.append(wrap);
    if (item.caption) {
      const caption = document.createElement("div");
      caption.className = "photo-caption";
      caption.textContent = item.caption;
      card.append(caption);
    }
  } else {
    const pin = document.createElement("div");
    pin.className = "note-pin";
    const text = document.createElement("p");
    text.className = "note-copy";
    text.textContent = item.text;
    const author = document.createElement("span");
    author.className = "note-author";
    author.textContent = `— ${item.author || "A friend"}`;
    card.append(pin, text, author);
  }

  card.addEventListener("dragstart", (event) => {
    card.classList.add("dragging");
    event.dataTransfer.setData("text/plain", item.id);
    event.dataTransfer.effectAllowed = "move";
  });
  card.addEventListener("dragend", () => card.classList.remove("dragging"));
  card.addEventListener("dragover", (event) => {
    event.preventDefault();
    card.classList.add("drag-over");
  });
  card.addEventListener("dragleave", () => card.classList.remove("drag-over"));
  card.addEventListener("drop", (event) => {
    event.preventDefault();
    card.classList.remove("drag-over");
    const movedId = event.dataTransfer.getData("text/plain");
    const from = items.findIndex(({ id }) => id === movedId);
    const to = items.findIndex(({ id }) => id === item.id);
    if (from < 0 || to < 0 || from === to) return;
    const [moved] = items.splice(from, 1);
    items.splice(to, 0, moved);
    saveItems();
    render();
  });
  return card;
}

function render() {
  board.replaceChildren(...items.map(createCard));
  count.textContent = `${items.length} ${items.length === 1 ? "little thing" : "little things"}`;
}

function applyTheme(name) {
  const theme = themes[name];
  if (!theme) return;
  document.documentElement.style.setProperty("--page", theme.page);
  document.documentElement.style.setProperty("--accent", theme.accent);
  document.querySelectorAll(".swatch").forEach((swatch) => {
    const active = swatch.dataset.theme === name;
    swatch.classList.toggle("active", active);
    swatch.setAttribute("aria-pressed", String(active));
  });
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), 2800);
}

document.querySelector("#add-note-button").addEventListener("click", () => {
  document.querySelector("#note-text").value = "";
  dialog.showModal();
  document.querySelector("#note-text").focus();
});

document.querySelector("#close-dialog").addEventListener("click", () => dialog.close());
dialog.addEventListener("click", (event) => {
  if (event.target === dialog) dialog.close();
});

document.querySelector("#note-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const text = document.querySelector("#note-text").value.trim();
  if (!text) return;
  const colors = ["lilac", "yellow", "green", "pink"];
  items.unshift({
    id: crypto.randomUUID(),
    type: "note",
    text,
    author: document.querySelector("#note-author").value.trim() || "A friend",
    color: colors[Math.floor(Math.random() * colors.length)]
  });
  saveItems();
  render();
  dialog.close();
  showToast("Your note is on the board ✨");
});

document.querySelector("#add-image-button").addEventListener("click", () => document.querySelector("#image-input").click());
document.querySelector("#image-input").addEventListener("change", (event) => {
  const file = event.target.files[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    showToast("Choose an image file to add to your board.");
    event.target.value = "";
    return;
  }
  if (file.size > 2 * 1024 * 1024) {
    showToast("That photo is a little large. Choose one under 2 MB.");
    event.target.value = "";
    return;
  }
  const reader = new FileReader();
  reader.addEventListener("load", () => {
    items.unshift({ id: crypto.randomUUID(), type: "image", src: reader.result, caption: file.name.replace(/\.[^.]+$/, "") });
    saveItems();
    render();
    showToast("A new photo for the moodboard ✨");
    event.target.value = "";
  });
  reader.addEventListener("error", () => showToast("That photo couldn't be opened. Try another one."));
  reader.readAsDataURL(file);
});

document.querySelectorAll(".swatch").forEach((swatch) => {
  swatch.addEventListener("click", () => {
    applyTheme(swatch.dataset.theme);
    try {
      localStorage.setItem(`${STORAGE_KEY}-theme`, swatch.dataset.theme);
    } catch (error) {
      console.warn("Couldn't save the board color.", error);
    }
  });
});

document.querySelector("#invite-button").addEventListener("click", () => {
  showToast("Friend invites and shared live boards are coming soon.");
});

try {
  const theme = localStorage.getItem(`${STORAGE_KEY}-theme`);
  if (theme && themes[theme]) applyTheme(theme);
} catch (error) {
  console.warn("Couldn't load the saved board color.", error);
}

render();
