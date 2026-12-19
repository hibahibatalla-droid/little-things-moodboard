const STORAGE_KEY = "little-things-moodboard-v1";
const FIREBASE_DATABASE_URL = "https://little-things-aaa98-default-rtdb.europe-west1.firebasedatabase.app";
const BOARD_ID_PATTERN = /^[A-Za-z0-9_-]{20,}$/;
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

function createBoardIdentity() {
  const hashParams = new URLSearchParams(window.location.hash.slice(1));
  if (hashParams.has("board")) {
    const linkedBoardId = hashParams.get("board");
    return { id: linkedBoardId, migrateLegacy: false, invalid: !BOARD_ID_PATTERN.test(linkedBoardId || "") };
  }

  let savedBoardId = null;
  try {
    savedBoardId = localStorage.getItem(`${STORAGE_KEY}-board-id`);
  } catch (error) {
    console.warn("Couldn't load the saved board link.", error);
  }

  const hasSavedBoardId = BOARD_ID_PATTERN.test(savedBoardId || "");
  const boardId = hasSavedBoardId ? savedBoardId : crypto.randomUUID().replace(/-/g, "");
  if (!hasSavedBoardId) {
    try {
      localStorage.setItem(`${STORAGE_KEY}-board-id`, boardId);
    } catch (error) {
      console.warn("Couldn't save the board link.", error);
    }
  }

  const nextHash = new URLSearchParams({ board: boardId });
  try {
    history.replaceState(null, "", `${location.pathname}${location.search}#${nextHash}`);
  } catch (error) {
    console.warn("Couldn't add the board link to the address bar.", error);
  }
  return { id: boardId, migrateLegacy: !hasSavedBoardId, invalid: false };
}

const boardIdentity = createBoardIdentity();
const boardId = boardIdentity.id;
const itemsStorageKey = `${STORAGE_KEY}:${boardId}:items`;
const themeStorageKey = `${STORAGE_KEY}:${boardId}:theme`;
const remoteBoardUrl = `${FIREBASE_DATABASE_URL}/boards/${encodeURIComponent(boardId)}.json`;
const clientId = crypto.randomUUID().replace(/-/g, "");
const board = document.querySelector("#moodboard");
const count = document.querySelector("#item-count");
const toast = document.querySelector("#toast");
const dialog = document.querySelector("#note-dialog");
let toastTimer;
let items = loadItems();
let activeDrag;
let activeTheme = loadTheme();
let remoteReady = false;
let applyingRemote = false;
let remoteWriteTimer;
let remoteEvents;
let pendingRemoteBoard;

function loadItems() {
  try {
    let saved = localStorage.getItem(itemsStorageKey);
    if (!saved && boardIdentity.migrateLegacy) {
      saved = localStorage.getItem(STORAGE_KEY);
      if (saved) localStorage.setItem(itemsStorageKey, saved);
    }
    const parsed = saved ? JSON.parse(saved) : starterItems;
    return Array.isArray(parsed) ? parsed : starterItems;
  } catch (error) {
    console.warn("Couldn't load the saved moodboard.", error);
    return starterItems;
  }
}

function loadTheme() {
  try {
    let theme = localStorage.getItem(themeStorageKey);
    if (!theme && boardIdentity.migrateLegacy) {
      theme = localStorage.getItem(`${STORAGE_KEY}-theme`);
      if (theme) localStorage.setItem(themeStorageKey, theme);
    }
    return themes[theme] ? theme : "cream";
  } catch (error) {
    console.warn("Couldn't load the saved board color.", error);
    return "cream";
  }
}

function setSavedStatus(message, failed = false) {
  const status = document.querySelector(".saved-status");
  const dot = document.createElement("span");
  dot.className = failed ? "status-dot status-dot-error" : "status-dot";
  status.replaceChildren(dot, document.createTextNode(message));
}

function saveItems() {
  try {
    localStorage.setItem(itemsStorageKey, JSON.stringify(items));
  } catch (error) {
    setSavedStatus("Could not save", true);
    showToast("This browser is out of storage space. Try a smaller photo.");
    console.error("Couldn't save the moodboard.", error);
  }
  if (remoteReady && !applyingRemote) scheduleRemoteSave();
  else if (!remoteReady) setSavedStatus("Saved on this device");
}

function getBoardItemsInOrder() {
  const itemsById = new Map(items.map((item) => [item.id, item]));
  return Array.from(board.querySelectorAll(".mood-card"))
    .map((card) => itemsById.get(card.dataset.id))
    .filter(Boolean);
}

function finishPointerDrag(event) {
  if (!activeDrag || activeDrag.pointerId !== event.pointerId) return;
  const drag = activeDrag;
  activeDrag = null;
  drag.placeholder.replaceWith(drag.card);
  drag.card.classList.remove("pointer-dragging");
  drag.card.style.position = "";
  drag.card.style.left = "";
  drag.card.style.top = "";
  drag.card.style.width = "";
  drag.card.style.zIndex = "";
  drag.card.style.margin = "";
  if (!drag.moved) return;
  items = getBoardItemsInOrder();
  applyPendingRemoteBoard();
  saveItems();
  showToast("Moved item on the board.");
}

function movePointerDrag(event) {
  if (!activeDrag || activeDrag.pointerId !== event.pointerId) return;
  const drag = activeDrag;
  const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
  if (!drag.moved && distance < 6) return;
  drag.moved = true;
  drag.card.classList.add("pointer-dragging");
  drag.card.style.left = `${event.clientX - drag.offsetX}px`;
  drag.card.style.top = `${event.clientY - drag.offsetY}px`;

  const edgeSize = 64;
  if (event.clientY < edgeSize) {
    window.scrollBy(0, -Math.ceil((edgeSize - event.clientY) / 5));
  } else if (event.clientY > window.innerHeight - edgeSize) {
    window.scrollBy(0, Math.ceil((event.clientY - (window.innerHeight - edgeSize)) / 5));
  }

  const pointedElement = document.elementFromPoint(event.clientX, event.clientY);
  const target = pointedElement && pointedElement.closest(".mood-card");
  if (!target || target === drag.card || target === drag.placeholder) return;
  const bounds = target.getBoundingClientRect();
  const placeAfter = event.clientY > bounds.top + bounds.height / 2;
  if (placeAfter && target.nextElementSibling !== drag.placeholder) {
    target.after(drag.placeholder);
  } else if (!placeAfter && target.previousElementSibling !== drag.placeholder) {
    target.before(drag.placeholder);
  }
}

function startPointerDrag(event, card, handle) {
  if (event.button !== 0 || activeDrag) return;
  event.preventDefault();
  const bounds = card.getBoundingClientRect();
  const placeholder = document.createElement("div");
  placeholder.className = "mood-card reorder-placeholder";
  placeholder.style.height = `${bounds.height}px`;
  card.before(placeholder);
  document.body.append(card);
  card.style.position = "fixed";
  card.style.left = `${bounds.left}px`;
  card.style.top = `${bounds.top}px`;
  card.style.width = `${bounds.width}px`;
  card.style.zIndex = "10";
  card.style.margin = "0";
  activeDrag = {
    card,
    handle,
    placeholder,
    pointerId: event.pointerId,
    offsetX: event.clientX - bounds.left,
    offsetY: event.clientY - bounds.top,
    startX: event.clientX,
    startY: event.clientY,
    moved: false
  };
  handle.setPointerCapture(event.pointerId);
}

function createCard(item) {
  const card = document.createElement("article");
  card.className = `mood-card ${item.type === "note" ? `note-card note-${item.color || "lilac"}` : "photo-card"}`;
  card.dataset.id = item.id;
  card.draggable = false;

  const moveHandle = document.createElement("button");
  moveHandle.className = "card-move-handle";
  moveHandle.type = "button";
  moveHandle.setAttribute("aria-label", `Drag to move ${item.type === "image" ? "photo" : "note"}; use arrow keys to reorder`);
  moveHandle.title = "Drag to move; use ↑ and ↓ to reorder";
  moveHandle.textContent = "⠿";
  moveHandle.addEventListener("pointerdown", (event) => startPointerDrag(event, card, moveHandle));
  moveHandle.addEventListener("pointermove", movePointerDrag);
  moveHandle.addEventListener("pointerup", finishPointerDrag);
  moveHandle.addEventListener("pointercancel", finishPointerDrag);
  moveHandle.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const neighbor = event.key === "ArrowUp" ? card.previousElementSibling : card.nextElementSibling;
    if (!neighbor || !neighbor.classList.contains("mood-card")) return;
    if (event.key === "ArrowUp") board.insertBefore(card, neighbor);
    else board.insertBefore(neighbor, card);
    items = getBoardItemsInOrder();
    saveItems();
    showToast(event.key === "ArrowUp" ? "Moved item earlier on the board." : "Moved item later on the board.");
  });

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
  card.append(moveHandle, remove);

  if (item.type === "image") {
    const wrap = document.createElement("div");
    wrap.className = "photo-wrap";
    const image = document.createElement("img");
    image.src = item.src;
    image.alt = item.caption || "A photo on the moodboard";
    image.loading = "lazy";
    image.draggable = false;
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

  return card;
}

function render() {
  board.replaceChildren(...items.map(createCard));
  count.textContent = `${items.length} ${items.length === 1 ? "little thing" : "little things"}`;
}

function validSharedBoard(data) {
  if (!data || !Array.isArray(data.items) || data.items.length > 200) return false;
  return data.items.every((item) => {
    if (!item || typeof item.id !== "string") return false;
    if (item.type === "note") return typeof item.text === "string" && item.text.length <= 240;
    if (item.type !== "image" || typeof item.src !== "string" || item.src.length > 3_000_000) return false;
    return item.src.startsWith("data:image/") || !/^(?:[a-z]+:|\/\/)/i.test(item.src);
  });
}

function applyRemoteBoard(data) {
  if (!validSharedBoard(data)) {
    setSavedStatus("Shared board data is invalid", true);
    showToast("Couldn't load this shared board. Its data is invalid.");
    console.error("Received invalid shared board data.");
    return false;
  }
  if (activeDrag) {
    pendingRemoteBoard = data;
    return true;
  }

  applyingRemote = true;
  items = data.items;
  activeTheme = themes[data.theme] ? data.theme : "cream";
  render();
  applyTheme(activeTheme);
  try {
    localStorage.setItem(itemsStorageKey, JSON.stringify(items));
    localStorage.setItem(themeStorageKey, activeTheme);
  } catch (error) {
    console.warn("Couldn't cache the shared board on this device.", error);
  }
  applyingRemote = false;
  setSavedStatus("Live with friends");
  return true;
}

function applyPendingRemoteBoard() {
  if (!pendingRemoteBoard) return;
  const remoteBoard = pendingRemoteBoard;
  pendingRemoteBoard = null;
  const remoteItemsById = new Map(remoteBoard.items.map((item) => [item.id, item]));
  const localItemIds = new Set(items.map((item) => item.id));
  items = items.map(({ id }) => remoteItemsById.get(id)).filter(Boolean);
  items.push(...remoteBoard.items.filter(({ id }) => !localItemIds.has(id)));
  activeTheme = themes[remoteBoard.theme] ? remoteBoard.theme : "cream";
  render();
  applyTheme(activeTheme);
}

async function writeRemoteBoard(initial = false) {
  const data = {
    items,
    theme: activeTheme,
    updatedAt: Date.now(),
    clientId
  };
  try {
    const response = await fetch(remoteBoardUrl, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });
    if (!response.ok) throw new Error(`Firebase returned HTTP ${response.status}.`);
    setSavedStatus("Live with friends");
    return true;
  } catch (error) {
    if (initial) throw error;
    setSavedStatus("Couldn't sync", true);
    showToast("Couldn't sync this change. Check your connection.");
    console.error("Couldn't save the shared moodboard.", error);
    return false;
  }
}

function scheduleRemoteSave() {
  if (!remoteReady || applyingRemote) return;
  clearTimeout(remoteWriteTimer);
  setSavedStatus("Syncing…");
  remoteWriteTimer = setTimeout(() => writeRemoteBoard(), 180);
}

function receiveRemoteUpdate(event) {
  let update;
  try {
    update = JSON.parse(event.data);
  } catch (error) {
    console.error("Couldn't read a shared moodboard update.", error);
    return;
  }
  if (update.path !== "/" || !update.data || update.data.clientId === clientId) return;
  applyRemoteBoard(update.data);
}

async function connectSharedBoard() {
  const inviteButton = document.querySelector("#invite-button");
  if (boardIdentity.invalid) {
    inviteButton.disabled = true;
    setSavedStatus("Invalid invite link", true);
    showToast("This board invite link is invalid.");
    return;
  }
  setSavedStatus("Connecting…");
  try {
    const response = await fetch(remoteBoardUrl);
    if (!response.ok) throw new Error(`Firebase returned HTTP ${response.status}.`);
    const remoteBoard = await response.json();
    if (remoteBoard === null) {
      await writeRemoteBoard(true);
    } else if (!applyRemoteBoard(remoteBoard)) {
      throw new Error("The shared board data is invalid.");
    }

    remoteReady = true;
    inviteButton.disabled = false;
    remoteEvents = new EventSource(remoteBoardUrl);
    remoteEvents.addEventListener("put", receiveRemoteUpdate);
    remoteEvents.addEventListener("patch", receiveRemoteUpdate);
    remoteEvents.addEventListener("cancel", () => {
      remoteReady = false;
      setSavedStatus("Sync access denied", true);
      showToast("Firebase denied access to this board.");
    });
    remoteEvents.onopen = () => setSavedStatus("Live with friends");
    remoteEvents.onerror = () => {
      setSavedStatus("Reconnecting…", true);
      console.warn("The shared moodboard connection was interrupted.");
    };
    setSavedStatus("Live with friends");
  } catch (error) {
    remoteReady = false;
    inviteButton.disabled = true;
    setSavedStatus("Sync unavailable", true);
    showToast("Couldn't connect to the shared board.");
    console.error("Couldn't connect to Firebase Realtime Database.", error);
  }
}

async function shareBoard() {
  const url = new URL(location.href);
  url.search = "";
  url.hash = new URLSearchParams({ board: boardId }).toString();
  try {
    if (navigator.share) {
      await navigator.share({ title: "Little Things moodboard", url: url.href });
      return;
    }
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(url.href);
      showToast("Invite link copied. Anyone with it can view and edit.");
      return;
    }
    showToast("Copy the board link from your address bar to invite a friend.");
  } catch (error) {
    if (error.name !== "AbortError") {
      showToast("Couldn't share the invite link.");
      console.error("Couldn't share the moodboard link.", error);
    }
  }
}

function applyTheme(name) {
  const theme = themes[name];
  if (!theme) return;
  activeTheme = name;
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
      localStorage.setItem(themeStorageKey, swatch.dataset.theme);
    } catch (error) {
      console.warn("Couldn't save the board color.", error);
    }
    scheduleRemoteSave();
  });
});

document.querySelector("#invite-button").disabled = true;
document.querySelector("#invite-button").addEventListener("click", shareBoard);
document.querySelector(".brand").addEventListener("click", (event) => event.preventDefault());
applyTheme(activeTheme);
render();
connectSharedBoard();
