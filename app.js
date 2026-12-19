const STORAGE_KEY = "little-things-moodboard-v1";
const FIREBASE_DATABASE_URL = "https://little-things-aaa98-default-rtdb.europe-west1.firebasedatabase.app";
const BOARD_ID_PATTERN = /^[A-Za-z0-9_-]{20,}$/;
const BOARD_LIST_STORAGE_KEY = `${STORAGE_KEY}-board-list`;
const MAX_SAVED_BOARDS = 50;
const MAX_ALBUMS = 500;
const MAX_ITEMS_PER_ALBUM = 200;
const MAX_COMMENTS_PER_PHOTO = 40;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_DATA_URL_LENGTH = Math.ceil(MAX_PHOTO_BYTES / 3) * 4 + 128;
const PRIVATE_DATABASE_NAME = `${STORAGE_KEY}-private`;
const PRIVATE_ALBUMS_STORE = "boards";
const NOTE_COLORS = ["lilac", "yellow", "green", "pink"];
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

function createAlbum(name, kind, items = [], monthKey = null, id = crypto.randomUUID()) {
  return { id, name, kind, monthKey, items };
}

function loadSavedBoards() {
  try {
    const saved = JSON.parse(localStorage.getItem(BOARD_LIST_STORAGE_KEY));
    if (!Array.isArray(saved)) return [];
    return saved.filter((entry) => entry && BOARD_ID_PATTERN.test(entry.id || "")
      && typeof entry.name === "string" && entry.name.trim().length > 0 && entry.name.length <= 40
      && Number.isFinite(entry.updatedAt));
  } catch (error) {
    console.warn("Couldn't load the saved board list.", error);
    return [];
  }
}

function rememberBoard(id, name = "") {
  if (!BOARD_ID_PATTERN.test(id || "")) return "";
  const savedBoards = loadSavedBoards();
  const existing = savedBoards.find((entry) => entry.id === id);
  const cleanName = typeof name === "string" ? name.trim().slice(0, 40) : "";
  const boardName = cleanName || existing?.name || `Board ${id.slice(-4)}`;
  const nextBoards = [
    { id, name: boardName, updatedAt: Date.now() },
    ...savedBoards.filter((entry) => entry.id !== id)
  ].slice(0, MAX_SAVED_BOARDS);
  try {
    localStorage.setItem(BOARD_LIST_STORAGE_KEY, JSON.stringify(nextBoards));
  } catch (error) {
    console.warn("Couldn't save the board list on this device.", error);
  }
  return boardName;
}

function createBoardIdentity() {
  const hashParams = new URLSearchParams(window.location.hash.slice(1));
  if (hashParams.has("board")) {
    const linkedBoardId = hashParams.get("board");
    if (BOARD_ID_PATTERN.test(linkedBoardId || "")) {
      rememberBoard(linkedBoardId);
      try {
        localStorage.setItem(`${STORAGE_KEY}-board-id`, linkedBoardId);
      } catch (error) {
        console.warn("Couldn't save this shared album for the home-screen app.", error);
      }
    }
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
  rememberBoard(boardId);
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
let boardName = loadSavedBoards().find((entry) => entry.id === boardId)?.name || `Board ${boardId.slice(-4)}`;
const itemsStorageKey = `${STORAGE_KEY}:${boardId}:items`;
const boardStorageKey = `${STORAGE_KEY}:${boardId}:board`;
const themeStorageKey = `${STORAGE_KEY}:${boardId}:theme`;
const activeAlbumStorageKey = `${STORAGE_KEY}:${boardId}:active-album`;
const profileNameStorageKey = `${STORAGE_KEY}-display-name`;
const memberIdStorageKey = `${STORAGE_KEY}-member-id`;
const remoteBoardUrl = `${FIREBASE_DATABASE_URL}/boards/${encodeURIComponent(boardId)}.json`;
const clientId = loadClientId();
const board = document.querySelector("#moodboard");
const count = document.querySelector("#item-count");
const toast = document.querySelector("#toast");
const noteDialog = document.querySelector("#note-dialog");
const albumDialog = document.querySelector("#album-dialog");
const profileDialog = document.querySelector("#profile-dialog");
const commentDialog = document.querySelector("#comment-dialog");
const installDialog = document.querySelector("#install-dialog");
let toastTimer;
let albums = loadAlbums();
let privateAlbums = [];
let selectiveAlbums = [];
let privateStorageAvailable = false;
let activeAlbumId = loadActiveAlbumId();
let items = getActiveAlbum().items;
let activeDrag;
let activeTheme = loadTheme();
let displayName = loadDisplayName();
let members = loadMembers();
let currentAccount = window.friendSharing.currentUser();
let pendingShareAlbumId = null;
let accountMode = "sign-in";
let remoteReady = false;
let applyingRemote = false;
let privateDatabasePromise;
let remoteWriteTimer;
let selectiveAlbumWriteTimer;
let remoteEvents;
let pendingRemoteBoard;
let albumDialogMode = "new";
let commentingImageId = null;

function validItem(item) {
  if (!item || typeof item.id !== "string") return false;
  if (item.type === "note") {
    return typeof item.text === "string" && item.text.length <= 240
      && (item.author === undefined || (typeof item.author === "string" && item.author.length <= 40))
      && (item.color === undefined || NOTE_COLORS.includes(item.color));
  }
  if (item.type !== "image" || typeof item.src !== "string" || item.src.length > MAX_IMAGE_DATA_URL_LENGTH) return false;
  if (!item.src.startsWith("data:image/") && /^(?:[a-z]+:|\/\/)/i.test(item.src)) return false;
  if (item.caption !== undefined && (typeof item.caption !== "string" || item.caption.length > 120)) return false;
  if (item.comments !== undefined) {
    if (!Array.isArray(item.comments) || item.comments.length > MAX_COMMENTS_PER_PHOTO) return false;
    if (!item.comments.every((comment) => comment && typeof comment.id === "string"
      && typeof comment.text === "string" && comment.text.length <= 300
      && typeof comment.author === "string" && comment.author.length <= 40)) return false;
  }
  return true;
}

function validAlbum(album) {
  return album && typeof album.id === "string"
    && typeof album.name === "string" && album.name.trim().length > 0 && album.name.length <= 50
    && (album.kind === "month" || album.kind === "custom")
    && (album.monthKey === null || album.monthKey === undefined || /^\d{4}-(0[1-9]|1[0-2])$/.test(album.monthKey))
    && (album.items === undefined || album.items === null || Array.isArray(album.items))
    && (album.items || []).length <= MAX_ITEMS_PER_ALBUM && (album.items || []).every(validItem);
}

function validAlbums(value, allowEmpty = false) {
  if (!Array.isArray(value) || (!allowEmpty && value.length < 1) || value.length > MAX_ALBUMS) return false;
  return value.every(validAlbum);
}

function normalizeAlbums(value) {
  return value.map((album) => ({ ...album, items: Array.isArray(album.items) ? album.items : [] }));
}

function openPrivateDatabase() {
  if (!window.indexedDB) return Promise.reject(new Error("This browser does not support private album storage."));
  if (!privateDatabasePromise) {
    privateDatabasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(PRIVATE_DATABASE_NAME, 1);
      request.addEventListener("upgradeneeded", () => {
        request.result.createObjectStore(PRIVATE_ALBUMS_STORE, { keyPath: "boardId" });
      });
      request.addEventListener("success", () => {
        const database = request.result;
        database.addEventListener("versionchange", () => {
          database.close();
          privateDatabasePromise = null;
        });
        resolve(database);
      });
      request.addEventListener("error", () => {
        privateDatabasePromise = null;
        reject(request.error || new Error("Private album storage could not be opened."));
      });
    });
  }
  return privateDatabasePromise;
}

async function loadPrivateAlbums() {
  const database = await openPrivateDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(PRIVATE_ALBUMS_STORE, "readonly");
    const request = transaction.objectStore(PRIVATE_ALBUMS_STORE).get(boardId);
    request.addEventListener("success", () => {
      const savedAlbums = request.result ? request.result.albums : [];
      if (!validAlbums(savedAlbums, true)) {
        reject(new Error("Private album data on this device is invalid."));
        return;
      }
      resolve(normalizeAlbums(savedAlbums));
    });
    request.addEventListener("error", () => reject(request.error || new Error("Private albums could not be loaded.")));
  });
}

async function persistPrivateAlbums(value) {
  const database = await openPrivateDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(PRIVATE_ALBUMS_STORE, "readwrite");
    transaction.objectStore(PRIVATE_ALBUMS_STORE).put({ boardId, albums: value });
    transaction.addEventListener("complete", resolve);
    transaction.addEventListener("error", () => reject(transaction.error || new Error("Private albums could not be saved.")));
    transaction.addEventListener("abort", () => reject(transaction.error || new Error("Saving private albums was canceled.")));
  });
}

function validMembers(value) {
  return value === undefined || (Array.isArray(value) && value.length <= 40
    && value.every((member) => member && typeof member.id === "string"
      && typeof member.name === "string" && member.name.trim().length > 0 && member.name.length <= 32));
}

function loadAlbums() {
  try {
    const savedBoard = JSON.parse(localStorage.getItem(boardStorageKey));
    if (savedBoard && validAlbums(savedBoard.albums)) return savedBoard.albums;

    let savedItems = localStorage.getItem(itemsStorageKey);
    if (!savedItems && boardIdentity.migrateLegacy) {
      savedItems = localStorage.getItem(STORAGE_KEY);
      if (savedItems) localStorage.setItem(itemsStorageKey, savedItems);
    }
    const parsed = savedItems ? JSON.parse(savedItems) : starterItems;
    return [createAlbum("Little moments", "custom", Array.isArray(parsed) ? parsed : starterItems, null, "album-main")];
  } catch (error) {
    console.warn("Couldn't load the saved moodboard.", error);
    return [createAlbum("Little moments", "custom", starterItems, null, "album-main")];
  }
}

function findAlbum(id) {
  return albums.find((album) => album.id === id)
    || selectiveAlbums.find((album) => album.id === id)
    || privateAlbums.find((album) => album.id === id);
}

function getActiveAlbum() {
  return findAlbum(activeAlbumId) || albums[0] || privateAlbums[0] || selectiveAlbums[0];
}

function getAlbumCount() {
  return new Set([...albums, ...privateAlbums, ...selectiveAlbums].map((album) => album.id)).size;
}

function isPrivateAlbum(id = activeAlbumId) {
  return !isSelectiveAlbum(id) && privateAlbums.some((album) => album.id === id);
}

function isSelectiveAlbum(id = activeAlbumId) {
  return selectiveAlbums.some((album) => album.id === id);
}

function ownsActiveAlbum() {
  const album = getActiveAlbum();
  return isSelectiveAlbum() && album.ownerUid === currentAccount?.uid;
}

function saveActiveAlbumSelection() {
  try {
    localStorage.setItem(activeAlbumStorageKey, activeAlbumId);
  } catch (error) {
    console.warn("Couldn't save the selected album.", error);
  }
}

function loadActiveAlbumId() {
  try {
    const savedId = localStorage.getItem(activeAlbumStorageKey);
    return savedId || albums[0].id;
  } catch (error) {
    console.warn("Couldn't load the selected album.", error);
    return albums[0].id;
  }
}

function loadTheme() {
  try {
    const savedBoard = JSON.parse(localStorage.getItem(boardStorageKey));
    if (savedBoard && themes[savedBoard.theme]) return savedBoard.theme;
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

function loadMembers() {
  try {
    const savedBoard = JSON.parse(localStorage.getItem(boardStorageKey));
    return savedBoard && validMembers(savedBoard.members) ? (savedBoard.members || []) : [];
  } catch (error) {
    console.warn("Couldn't load the people on this board.", error);
    return [];
  }
}

function loadDisplayName() {
  try {
    return (localStorage.getItem(profileNameStorageKey) || "").trim().slice(0, 32);
  } catch (error) {
    console.warn("Couldn't load your display name.", error);
    return "";
  }
}

function loadClientId() {
  try {
    const savedId = localStorage.getItem(memberIdStorageKey);
    if (savedId && /^[A-Za-z0-9_-]{20,}$/.test(savedId)) return savedId;
    const clientId = crypto.randomUUID().replace(/-/g, "");
    localStorage.setItem(memberIdStorageKey, clientId);
    return clientId;
  } catch (error) {
    console.warn("Couldn't save this device's member ID.", error);
    return crypto.randomUUID().replace(/-/g, "");
  }
}

function setSavedStatus(message, failed = false) {
  const status = document.querySelector(".saved-status");
  const dot = document.createElement("span");
  dot.className = failed ? "status-dot status-dot-error" : "status-dot";
  status.replaceChildren(dot, document.createTextNode(message));
}

function setCurrentSavedStatus() {
  setSavedStatus(isPrivateAlbum()
    ? "Private · saved on this device"
    : isSelectiveAlbum()
      ? "Shared with selected friends"
      : remoteReady ? "Live with friends" : "Saved on this device");
}

function saveSharedBoardLocally() {
  const savedBoard = JSON.stringify({ albums, theme: activeTheme, members });
  let savedLocally = false;
  try {
    localStorage.setItem(boardStorageKey, savedBoard);
    savedLocally = true;
  } catch (error) {
    try {
      localStorage.removeItem(itemsStorageKey);
      localStorage.setItem(boardStorageKey, savedBoard);
      savedLocally = true;
    } catch (retryError) {
      console.error("Couldn't cache the shared album on this device.", retryError);
      setSavedStatus(remoteReady ? "Syncing online" : "Could not save", true);
      showToast(remoteReady
        ? "This device's offline cache is full. Keep the page online to sync this change."
        : "This browser is out of storage space. Try a smaller photo.");
      console.error("Couldn't save the moodboard locally.", error);
    }
  }
  if (savedLocally) {
    localStorage.removeItem(itemsStorageKey);
    if (boardIdentity.migrateLegacy) localStorage.removeItem(STORAGE_KEY);
  }
  return savedLocally;
}

function saveItems(forceSharedSync = false) {
  const album = getActiveAlbum();
  if (isSelectiveAlbum() && !album.canPost) {
    showToast("You can view this album but can't post to it.");
    return;
  }
  if (album) album.items = items;
  if (isSelectiveAlbum()) {
    clearTimeout(selectiveAlbumWriteTimer);
    setSavedStatus("Syncing friend album…");
    selectiveAlbumWriteTimer = setTimeout(() => {
      window.friendSharing.saveAlbumItems(boardId, album.id, items)
        .then(setCurrentSavedStatus)
        .catch((error) => {
          setSavedStatus("Couldn't sync friend album", true);
          showToast("Couldn't sync this friend album. Check your connection.");
          console.error("Couldn't save a friend-only album.", error);
        });
    }, 180);
    if (forceSharedSync) {
      saveSharedBoardLocally();
      if (remoteReady && !applyingRemote) scheduleRemoteSave();
    }
    return;
  }
  if (isPrivateAlbum()) {
    persistPrivateAlbums(privateAlbums)
      .then(() => {
        if (isPrivateAlbum()) setCurrentSavedStatus();
      })
      .catch((error) => {
        setSavedStatus("Private save failed", true);
        showToast("Couldn't save this private album on this device.");
        console.error("Couldn't save private albums to this device.", error);
      });
    if (!forceSharedSync) return;
  }
  saveSharedBoardLocally();
  if (remoteReady && !applyingRemote) scheduleRemoteSave();
  else if (!remoteReady) setCurrentSavedStatus();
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

  const canManageCards = !isSelectiveAlbum() || ownsActiveAlbum();
  const canPostToAlbum = !isSelectiveAlbum() || getActiveAlbum().canPost;
  if (canManageCards) {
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
  }

  if (item.type === "image") {
    const wrap = document.createElement("div");
    wrap.className = "photo-wrap";
    const image = document.createElement("img");
    image.src = item.src;
    image.alt = "A photo on the moodboard";
    image.loading = "lazy";
    image.draggable = false;
    wrap.append(image);
    card.append(wrap);
    const commentList = document.createElement("div");
    commentList.className = "photo-comments";
    (item.comments || []).forEach((comment) => {
      const entry = document.createElement("p");
      entry.className = "photo-comment";
      const copy = document.createElement("span");
      copy.textContent = comment.text;
      const author = document.createElement("span");
      author.className = "photo-comment-author";
      author.textContent = comment.author;
      entry.append(copy, author);
      commentList.append(entry);
    });
    if (canPostToAlbum) {
      const addComment = document.createElement("button");
      addComment.className = "photo-comment-button";
      addComment.type = "button";
      addComment.textContent = "＋ Add a comment";
      addComment.setAttribute("aria-label", "Add a comment to this photo");
      addComment.addEventListener("click", () => openCommentDialog(item.id));
      commentList.append(addComment);
    }
    card.append(commentList);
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
  renderAlbums();
  renderMembers();
}

function renderAlbums() {
  const album = getActiveAlbum();
  const tabList = document.querySelector("#album-tabs");
  tabList.replaceChildren();
  document.querySelector("#album-heading").textContent = album.name;
  board.setAttribute("aria-label", `${album.name} album`);

  const selectiveIds = new Set(selectiveAlbums.map((entry) => entry.id));
  [...albums, ...privateAlbums.filter((entry) => !selectiveIds.has(entry.id)), ...selectiveAlbums].forEach((entry) => {
    const privateAlbum = isPrivateAlbum(entry.id);
    const selectiveAlbum = isSelectiveAlbum(entry.id);
    const tab = document.createElement("button");
    tab.className = `album-tab${entry.id === activeAlbumId ? " active" : ""}${privateAlbum || selectiveAlbum ? " album-tab-private" : ""}`;
    tab.type = "button";
    tab.setAttribute("aria-pressed", String(entry.id === activeAlbumId));
    tab.setAttribute("aria-label", privateAlbum
      ? `${entry.name}, private to this device`
      : selectiveAlbum ? `${entry.name}, shared with selected friends` : `${entry.name}, shared`);
    tab.title = `${entry.items.length} ${entry.items.length === 1 ? "item" : "items"} · ${privateAlbum
      ? "Private to this device"
      : selectiveAlbum ? "Shared with selected accounts" : "Shared with this board"}`;
    const label = document.createElement("span");
    label.textContent = entry.name;
    tab.append(label);
    if (privateAlbum || selectiveAlbum) {
      const badge = document.createElement("span");
      badge.className = "album-privacy-badge";
      badge.textContent = privateAlbum ? "Private" : "Friends";
      tab.append(badge);
    }
    tab.addEventListener("click", () => selectAlbum(entry.id));
    tabList.append(tab);
  });
  const shareButton = document.querySelector("#share-album-button");
  shareButton.hidden = !isPrivateAlbum() && !ownsActiveAlbum();
  shareButton.textContent = isPrivateAlbum() ? "Share with friends" : "Manage access";
  shareButton.disabled = false;
  const readOnly = isSelectiveAlbum() && !album.canPost;
  document.querySelector("#add-note-button").disabled = readOnly;
  document.querySelector("#add-image-button").disabled = readOnly;
  document.querySelector("#rename-album-button").disabled = isSelectiveAlbum() && !ownsActiveAlbum();
}

function selectAlbum(id) {
  if (![...albums, ...privateAlbums, ...selectiveAlbums].some((album) => album.id === id)) return;
  activeAlbumId = id;
  items = getActiveAlbum().items;
  saveActiveAlbumSelection();
  render();
  setCurrentSavedStatus();
}

function renderMembers() {
  const memberList = document.querySelector("#member-stack");
  memberList.replaceChildren();
  const recentMembers = [...members].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  recentMembers.slice(0, 4).forEach((member, index) => {
    const avatar = document.createElement("span");
    avatar.className = `member-avatar member-avatar-${index % 4}`;
    avatar.textContent = member.name.trim().charAt(0).toUpperCase();
    avatar.title = member.name;
    avatar.setAttribute("aria-label", member.name);
    memberList.append(avatar);
  });
  if (members.length > 4) {
    const more = document.createElement("span");
    more.className = "member-more";
    more.textContent = `+${members.length - 4}`;
    more.title = recentMembers.slice(4).map((member) => member.name).join(", ");
    memberList.append(more);
  }
}

function updateProfileButton() {
  const label = displayName || "Add your name";
  document.querySelector("#profile-initial").textContent = displayName ? displayName.charAt(0).toUpperCase() : "?";
  document.querySelector("#profile-label").textContent = label;
  document.querySelector("#profile-button").setAttribute("aria-label", `Edit display name. Current name: ${label}`);
  document.querySelector("#profile-button").title = "Choose the name friends see on your notes and photos";
}

function registerCurrentMember() {
  if (!remoteReady || !displayName) return;
  const existing = members.find((member) => member.id === clientId);
  if (existing && existing.name === displayName) return;
  members = [...members.filter((member) => member.id !== clientId), { id: clientId, name: displayName, updatedAt: Date.now() }].slice(-40);
  renderMembers();
  saveItems(true);
}

function openCommentDialog(imageId) {
  commentingImageId = imageId;
  document.querySelector("#comment-text").value = "";
  commentDialog.showModal();
  document.querySelector("#comment-text").focus();
}

function validSharedBoard(data) {
  if (!data || !validMembers(data.members)) return false;
  if (Array.isArray(data.albums)) return validAlbums(data.albums);
  return Array.isArray(data.items) && data.items.length <= MAX_ITEMS_PER_ALBUM && data.items.every(validItem);
}

function removeAlreadySharedPrivateAlbums(sharedAlbums) {
  const sharedIds = new Set(sharedAlbums.map((album) => album.id));
  const remainingPrivateAlbums = privateAlbums.filter((album) => !sharedIds.has(album.id));
  if (remainingPrivateAlbums.length === privateAlbums.length) return;
  privateAlbums = remainingPrivateAlbums;
  persistPrivateAlbums(privateAlbums).catch((error) => {
    showToast("An album is shared, but its private copy couldn't be removed from this device.");
    console.error("Couldn't remove a shared album from private device storage.", error);
  });
}

function applyRemoteBoard(data) {
  if (!validSharedBoard(data)) {
    setSavedStatus("Shared board data is invalid", true);
    showToast("Couldn't load this shared board. Its data is invalid.");
    console.error("Received invalid shared board data.");
    return false;
  }
  const remoteAlbums = Array.isArray(data.albums)
    ? normalizeAlbums(data.albums)
    : [createAlbum("Little moments", "custom", data.items, null, "album-main")];
  if (activeDrag) {
    pendingRemoteBoard = data;
    return true;
  }

  removeAlreadySharedPrivateAlbums(remoteAlbums);
  applyingRemote = true;
  albums = remoteAlbums;
  members = data.members || [];
  const activeAlbumStillExists = [...albums, ...privateAlbums, ...selectiveAlbums].some((album) => album.id === activeAlbumId);
  if (!activeAlbumStillExists) activeAlbumId = albums[0].id;
  items = getActiveAlbum().items;
  activeTheme = themes[data.theme] ? data.theme : "cream";
  try {
    localStorage.setItem(themeStorageKey, activeTheme);
    localStorage.setItem(boardStorageKey, JSON.stringify({ albums, theme: activeTheme, members }));
    localStorage.setItem(activeAlbumStorageKey, activeAlbumId);
    localStorage.removeItem(itemsStorageKey);
  } catch (error) {
    console.warn("Couldn't cache the shared board on this device.", error);
  }
  applyingRemote = false;
  render();
  applyTheme(activeTheme);
  setCurrentSavedStatus();
  return true;
}

function applyPendingRemoteBoard() {
  if (!pendingRemoteBoard) return;
  const remoteBoard = pendingRemoteBoard;
  pendingRemoteBoard = null;
  const remoteAlbums = Array.isArray(remoteBoard.albums)
    ? normalizeAlbums(remoteBoard.albums)
    : [createAlbum("Little moments", "custom", remoteBoard.items, null, "album-main")];
  removeAlreadySharedPrivateAlbums(remoteAlbums);
  if (isPrivateAlbum() || isSelectiveAlbum()) {
    const currentAlbum = getActiveAlbum();
    if (currentAlbum) currentAlbum.items = items;
    albums = remoteAlbums;
    members = remoteBoard.members || [];
    if (![...albums, ...privateAlbums, ...selectiveAlbums].some((album) => album.id === activeAlbumId)) activeAlbumId = albums[0].id;
    items = getActiveAlbum().items;
    activeTheme = themes[remoteBoard.theme] ? remoteBoard.theme : "cream";
    render();
    applyTheme(activeTheme);
    setCurrentSavedStatus();
    return;
  }
  const currentAlbum = remoteAlbums.find((album) => album.id === activeAlbumId) || remoteAlbums[0];
  const remoteItemsById = new Map(currentAlbum.items.map((item) => [item.id, item]));
  const localItemIds = new Set(items.map((item) => item.id));
  const reorderedItems = items.map(({ id }) => remoteItemsById.get(id)).filter(Boolean);
  reorderedItems.push(...currentAlbum.items.filter(({ id }) => !localItemIds.has(id)));
  currentAlbum.items = reorderedItems;
  albums = remoteAlbums;
  members = remoteBoard.members || [];
  activeAlbumId = currentAlbum.id;
  items = currentAlbum.items;
  activeTheme = themes[remoteBoard.theme] ? remoteBoard.theme : "cream";
  render();
  applyTheme(activeTheme);
  setCurrentSavedStatus();
}

async function writeRemoteBoard(initial = false) {
  const data = {
    albums,
    members,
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
    setCurrentSavedStatus();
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
    renderAlbums();
    if (remoteBoard && !Array.isArray(remoteBoard.albums)) await writeRemoteBoard(true);
    remoteEvents = new EventSource(remoteBoardUrl);
    remoteEvents.addEventListener("put", receiveRemoteUpdate);
    remoteEvents.addEventListener("patch", receiveRemoteUpdate);
    remoteEvents.addEventListener("cancel", () => {
      remoteReady = false;
      renderAlbums();
      setSavedStatus("Sync access denied", true);
      showToast("Firebase denied access to this board.");
    });
    remoteEvents.onopen = setCurrentSavedStatus;
    remoteEvents.onerror = () => {
      setSavedStatus("Reconnecting…", true);
      console.warn("The shared moodboard connection was interrupted.");
    };
    setCurrentSavedStatus();
    registerCurrentMember();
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
      await navigator.share({ title: `${boardName} · Little Things`, url: url.href });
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

function openBoard(id) {
  if (!BOARD_ID_PATTERN.test(id || "")) return;
  const url = new URL(location.href);
  url.search = "";
  url.hash = new URLSearchParams({ board: id }).toString();
  location.assign(url.href);
}

function renderBoardList() {
  const list = document.querySelector("#board-list");
  list.replaceChildren();
  const savedBoards = loadSavedBoards();
  if (BOARD_ID_PATTERN.test(boardId) && !savedBoards.some((entry) => entry.id === boardId)) {
    savedBoards.unshift({ id: boardId, name: boardName, updatedAt: Date.now() });
  }
  savedBoards.forEach((entry) => {
    const button = document.createElement("button");
    button.className = "board-list-item";
    button.type = "button";
    button.disabled = entry.id === boardId;
    const name = document.createElement("span");
    name.className = "board-list-name";
    name.textContent = entry.name;
    const status = document.createElement("span");
    status.className = "board-list-status";
    status.textContent = entry.id === boardId ? "Current" : "Open";
    button.append(name, status);
    if (entry.id !== boardId) button.addEventListener("click", () => openBoard(entry.id));
    list.append(button);
  });
}

function closeBoardsDialog() {
  document.querySelector("#boards-dialog").close();
}

document.querySelector("#boards-button").addEventListener("click", () => {
  renderBoardList();
  document.querySelector("#boards-dialog").showModal();
});
document.querySelector("#close-boards-dialog").addEventListener("click", closeBoardsDialog);
document.querySelector("#done-boards-dialog").addEventListener("click", closeBoardsDialog);
document.querySelector("#create-board-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = document.querySelector("#new-board-name");
  const name = input.value.trim().slice(0, 40);
  if (!name) return;
  const newBoardId = crypto.randomUUID().replace(/-/g, "");
  rememberBoard(newBoardId, name);
  openBoard(newBoardId);
});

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
  document.querySelector("#note-author").value = displayName || "";
  noteDialog.showModal();
  document.querySelector("#note-text").focus();
});

document.querySelector("#close-dialog").addEventListener("click", () => noteDialog.close());
noteDialog.addEventListener("click", (event) => {
  if (event.target === noteDialog) noteDialog.close();
});

document.querySelector("#note-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (isSelectiveAlbum() && !getActiveAlbum().canPost) {
    showToast("You can view this album but can't post to it.");
    return;
  }
  const text = document.querySelector("#note-text").value.trim();
  if (!text) return;
  if (items.length >= MAX_ITEMS_PER_ALBUM) {
    showToast("This album has reached its item limit.");
    return;
  }
  items.unshift({
    id: crypto.randomUUID(),
    type: "note",
    text,
    author: document.querySelector("#note-author").value.trim() || displayName || "A friend",
    color: NOTE_COLORS[Math.floor(Math.random() * NOTE_COLORS.length)]
  });
  saveItems();
  render();
  noteDialog.close();
  showToast(isPrivateAlbum() ? "Note added to your private album." : "Your note is on the board ✨");
});

document.querySelector("#add-image-button").addEventListener("click", () => document.querySelector("#image-input").click());
function readImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(reader.result));
    reader.addEventListener("error", () => reject(reader.error || new Error("The image could not be read.")));
    reader.readAsDataURL(file);
  });
}

document.querySelector("#image-input").addEventListener("change", async (event) => {
  const files = Array.from(event.target.files || []);
  if (!files.length) return;
  if (isSelectiveAlbum() && !getActiveAlbum().canPost) {
    showToast("You can view this album but can't post to it.");
    event.target.value = "";
    return;
  }
  const targetAlbumId = activeAlbumId;
  const targetAlbum = findAlbum(targetAlbumId);
  if (!targetAlbum) {
    showToast("Choose an album before adding photos.");
    event.target.value = "";
    return;
  }
  const imageFiles = files.filter((file) => file.type.startsWith("image/") && file.size <= MAX_PHOTO_BYTES);
  const availableSlots = Math.max(0, MAX_ITEMS_PER_ALBUM - targetAlbum.items.length);
  const validFiles = imageFiles.slice(0, availableSlots);
  const invalidCount = files.length - imageFiles.length;
  const fullCount = imageFiles.length - validFiles.length;
  const skippedMessages = [];
  if (invalidCount) skippedMessages.push(`${invalidCount} file${invalidCount === 1 ? " was" : "s were"} skipped; choose images 5 MB or smaller.`);
  if (fullCount) skippedMessages.push(`Only ${availableSlots} more item${availableSlots === 1 ? "" : "s"} fit in this album.`);
  const loadedImages = await Promise.all(validFiles.map(async (file) => {
    try {
      return {
        id: crypto.randomUUID(),
        type: "image",
        src: await readImage(file),
        comments: []
      };
    } catch (error) {
      console.error("Couldn't read a selected photo.", error);
      return null;
    }
  }));
  const newImages = loadedImages.filter(Boolean);
  let addedCount = 0;
  if (newImages.length) {
    const destinationAlbum = findAlbum(targetAlbumId);
    if (!destinationAlbum) {
      showToast("That album is no longer available.");
      event.target.value = "";
      return;
    }
    const latestSlots = Math.max(0, MAX_ITEMS_PER_ALBUM - destinationAlbum.items.length);
    const acceptedImages = newImages.slice(0, latestSlots);
    if (acceptedImages.length < newImages.length) skippedMessages.push(`Only ${latestSlots} more item${latestSlots === 1 ? "" : "s"} fit in this album.`);
    addedCount = acceptedImages.length;
    destinationAlbum.items.unshift(...acceptedImages);
    if (activeAlbumId === targetAlbumId) items = destinationAlbum.items;
    saveItems();
    render();
  }
  if (loadedImages.some((image) => image === null)) skippedMessages.push("One or more photos couldn't be opened.");
  if (addedCount) skippedMessages.unshift(`${addedCount} photo${addedCount === 1 ? "" : "s"} added to ${targetAlbum.name}. Add comments on each photo.`);
  if (skippedMessages.length) showToast(skippedMessages.join(" "));
  event.target.value = "";
});

function openAlbumDialog(mode) {
  albumDialogMode = mode;
  document.querySelector("#album-dialog-title").textContent = mode === "rename" ? "Rename this album" : "Create an album";
  document.querySelector("#album-name").value = mode === "rename" ? getActiveAlbum().name : "";
  document.querySelector("#album-visibility-field").hidden = mode === "rename";
  if (mode === "new") {
    document.querySelector("#album-visibility").value = "shared";
    updateAlbumPrivacyHint();
  }
  albumDialog.showModal();
  document.querySelector("#album-name").focus();
}

function updateAlbumPrivacyHint() {
  const visibility = document.querySelector("#album-visibility").value;
  document.querySelector("#album-privacy-hint").textContent = visibility === "private"
    ? "Private albums stay in this browser on this device. They don't sync or appear to invitees, and aren't protected by a login."
    : "Anyone with your board invite link can view and edit shared albums.";
}

function updateFriendsButton() {
  const button = document.querySelector("#friends-button");
  button.textContent = currentAccount?.username
    ? `@${currentAccount.username}`
    : currentAccount ? "Set username" : "Sign in";
  button.setAttribute("aria-label", currentAccount?.username
    ? `Friends and account for ${currentAccount.username}`
    : currentAccount ? "Finish setting up your username" : "Sign in to manage friends");
}

function configureAccountDialog(mode) {
  accountMode = mode;
  const signedInWithoutUsername = mode === "username";
  const signingIn = mode === "sign-in";
  document.querySelector("#account-title").textContent = signingIn
    ? "Sign in"
    : signedInWithoutUsername ? "Choose your username" : "Create an account";
  document.querySelector("#account-intro").textContent = signingIn
    ? "Use your own email and password on any device."
    : signedInWithoutUsername
      ? "Your account is ready. Choose a unique username so friends can find you."
      : "Each friend signs in on their own device with their own email and password.";
  document.querySelector("#account-email-field").hidden = signedInWithoutUsername;
  document.querySelector("#account-password-field").hidden = signedInWithoutUsername;
  document.querySelector("#account-username-field").hidden = signingIn;
  document.querySelector("#account-email").required = !signedInWithoutUsername;
  document.querySelector("#account-password").required = !signedInWithoutUsername;
  document.querySelector("#account-password").autocomplete = signingIn ? "current-password" : "new-password";
  document.querySelector("#account-username").required = !signingIn;
  document.querySelector("#account-submit").textContent = signingIn
    ? "Sign in"
    : signedInWithoutUsername ? "Save username" : "Create account";
  document.querySelector("#account-mode-toggle").hidden = signedInWithoutUsername;
  document.querySelector("#account-mode-toggle").textContent = signingIn
    ? "New here? Create an account"
    : "Already have an account? Sign in";
}

function openAccountDialog(mode = "sign-in") {
  configureAccountDialog(currentAccount && !currentAccount.username ? "username" : mode);
  const error = document.querySelector("#account-error");
  error.hidden = true;
  error.textContent = "";
  document.querySelector("#account-dialog").showModal();
  document.querySelector(accountMode === "username" ? "#account-username" : "#account-email").focus();
}

async function submitAccountForm(event) {
  event.preventDefault();
  const submitButton = document.querySelector("#account-submit");
  const errorMessage = document.querySelector("#account-error");
  const email = document.querySelector("#account-email").value.trim();
  const password = document.querySelector("#account-password").value;
  const username = document.querySelector("#account-username").value.trim();
  submitButton.disabled = true;
  errorMessage.hidden = true;
  try {
    if (accountMode === "username" || (currentAccount && !currentAccount.username)) {
      await window.friendSharing.setUsername(username);
    } else if (accountMode === "sign-up") {
      await window.friendSharing.signUp(email, password);
      await window.friendSharing.setUsername(username);
    } else {
      await window.friendSharing.signIn(email, password);
      if (!currentAccount?.username) {
        configureAccountDialog("username");
        document.querySelector("#account-username").focus();
        return;
      }
    }
    document.querySelector("#account-dialog").close();
    showToast(`Signed in as @${currentAccount.username}.`);
    if (pendingShareAlbumId) await openShareFriendsDialog(pendingShareAlbumId);
  } catch (error) {
    errorMessage.textContent = currentAccount && !currentAccount.username
      ? `Your account is ready, but that username couldn't be saved: ${error.message}`
      : error.message;
    errorMessage.hidden = false;
  } finally {
    submitButton.disabled = false;
  }
}

function showFriendListMessage(container, message) {
  const note = document.createElement("p");
  note.className = "friend-list-empty";
  note.textContent = message;
  container.append(note);
}

async function openFriendsDialog() {
  if (!currentAccount?.username) {
    openAccountDialog(currentAccount ? "username" : "sign-in");
    showToast("Sign in and choose a username to manage friends.");
    return;
  }
  const dialog = document.querySelector("#friends-dialog");
  const list = document.querySelector("#friend-list");
  const error = document.querySelector("#friends-error");
  list.replaceChildren();
  error.hidden = true;
  try {
    const friends = await window.friendSharing.getFriends();
    if (!friends.length) showFriendListMessage(list, "Your list is empty. Add a friend's exact username above.");
    for (const friend of friends) {
      const row = document.createElement("div");
      row.className = "friend-row";
      const name = document.createElement("span");
      name.textContent = `@${friend.username}`;
      row.append(name);
      list.append(row);
    }
    if (!dialog.open) dialog.showModal();
  } catch (exception) {
    error.textContent = exception.message;
    error.hidden = false;
    if (!dialog.open) dialog.showModal();
  }
}

async function openShareFriendsDialog(albumId) {
  pendingShareAlbumId = albumId;
  if (!currentAccount?.username) {
    openAccountDialog(currentAccount ? "username" : "sign-in");
    showToast("Sign in and choose a username before sharing with selected friends.");
    return;
  }
  const album = findAlbum(albumId);
  if (!album) return;
  const list = document.querySelector("#share-friend-list");
  const error = document.querySelector("#share-friends-error");
  list.replaceChildren();
  error.hidden = true;
  try {
    const friends = await window.friendSharing.getFriends();
    if (!friends.length) {
      showFriendListMessage(list, "Add friends to your list before sharing an album.");
      document.querySelector("#confirm-share-friends").disabled = !isSelectiveAlbum(albumId);
    } else {
      document.querySelector("#confirm-share-friends").disabled = false;
      for (const friend of friends) {
        const label = document.createElement("label");
        label.className = "friend-select-option";
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.value = friend.uid;
        checkbox.checked = album.readers?.[friend.uid] === true;
        const name = document.createElement("span");
        name.textContent = `@${friend.username}`;
        label.append(checkbox, name);
        list.append(label);
      }
    }
    document.querySelector("#share-friends-title").textContent = `Share “${album.name}”`;
    const updateShareActionLabel = () => {
      const noFriendsSelected = list.querySelectorAll("input:checked").length === 0;
      document.querySelector("#confirm-share-friends").textContent = isSelectiveAlbum(albumId)
        ? noFriendsSelected ? "Stop sharing" : "Save access"
        : "Share album";
    };
    list.onchange = updateShareActionLabel;
    updateShareActionLabel();
    document.querySelector("#share-friends-dialog").showModal();
  } catch (exception) {
    error.textContent = exception.message;
    error.hidden = false;
    document.querySelector("#share-friends-dialog").showModal();
  }
}

async function saveFriendAlbumAccess() {
  const album = findAlbum(pendingShareAlbumId);
  if (!album) return;
  const selectedFriends = [...document.querySelectorAll("#share-friend-list input:checked")]
    .map((checkbox) => checkbox.value);
  const error = document.querySelector("#share-friends-error");
  const button = document.querySelector("#confirm-share-friends");
  if (!selectedFriends.length) {
    if (!isSelectiveAlbum(album.id)) {
      error.textContent = "Choose at least one friend to share this album.";
      error.hidden = false;
      return;
    }
    if (!window.confirm(`Stop sharing “${album.name}”? It will return to your private albums on this device.`)) return;
    button.disabled = true;
    error.hidden = true;
    try {
      const privateCopy = {
        id: album.id,
        name: album.name,
        kind: album.kind,
        monthKey: album.monthKey,
        items: album.items
      };
      const nextPrivateAlbums = [...privateAlbums.filter((entry) => entry.id !== album.id), privateCopy];
      await persistPrivateAlbums(nextPrivateAlbums);
      privateAlbums = nextPrivateAlbums;
      await window.friendSharing.deleteAlbum(boardId, album.id);
      selectiveAlbums = selectiveAlbums.filter((entry) => entry.id !== album.id);
      activeAlbumId = album.id;
      items = privateCopy.items;
      saveActiveAlbumSelection();
      document.querySelector("#share-friends-dialog").close();
      pendingShareAlbumId = null;
      render();
      setCurrentSavedStatus();
      showToast("Sharing stopped. The album is private on this device again.");
    } catch (exception) {
      error.textContent = exception.message;
      error.hidden = false;
    } finally {
      button.disabled = false;
    }
    return;
  }
  button.disabled = true;
  error.hidden = true;
  try {
    const sharedAlbum = await window.friendSharing.shareAlbum(boardId, album, selectedFriends);
    const activeSharedAlbum = { ...sharedAlbum, boardId, isSelectiveShare: true, canPost: true };
    selectiveAlbums = [...selectiveAlbums.filter((entry) => entry.id !== sharedAlbum.id), activeSharedAlbum];
    if (isPrivateAlbum(sharedAlbum.id)) {
      const nextPrivateAlbums = privateAlbums.filter((entry) => entry.id !== sharedAlbum.id);
      try {
        await persistPrivateAlbums(nextPrivateAlbums);
        privateAlbums = nextPrivateAlbums;
      } catch (exception) {
        console.warn("The friend album is shared, but its local private copy could not be removed.", exception);
        showToast("Album shared, but a private copy remains on this device.");
      }
    }
    activeAlbumId = activeSharedAlbum.id;
    items = activeSharedAlbum.items;
    saveActiveAlbumSelection();
    saveSharedBoardLocally();
    document.querySelector("#share-friends-dialog").close();
    pendingShareAlbumId = null;
    render();
    setCurrentSavedStatus();
    showToast(`Shared with ${selectedFriends.length} selected friend${selectedFriends.length === 1 ? "" : "s"}.`);
  } catch (exception) {
    error.textContent = exception.message;
    error.hidden = false;
  } finally {
    button.disabled = false;
  }
}

document.querySelector("#share-album-button").addEventListener("click", () => openShareFriendsDialog(activeAlbumId));
document.querySelector("#friends-button").addEventListener("click", openFriendsDialog);
document.querySelector("#account-form").addEventListener("submit", submitAccountForm);
document.querySelector("#account-mode-toggle").addEventListener("click", () => {
  configureAccountDialog(accountMode === "sign-in" ? "sign-up" : "sign-in");
});
function closeAccountDialog() {
  pendingShareAlbumId = null;
  document.querySelector("#account-dialog").close();
}
document.querySelector("#close-account-dialog").addEventListener("click", closeAccountDialog);
document.querySelector("#cancel-account-dialog").addEventListener("click", closeAccountDialog);
function closeFriendsDialog() {
  document.querySelector("#friends-dialog").close();
  if (pendingShareAlbumId) openShareFriendsDialog(pendingShareAlbumId);
}
document.querySelector("#close-friends-dialog").addEventListener("click", closeFriendsDialog);
document.querySelector("#done-friends-dialog").addEventListener("click", closeFriendsDialog);
document.querySelector("#friend-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = document.querySelector("#friend-username");
  const error = document.querySelector("#friends-error");
  try {
    await window.friendSharing.addFriend(input.value);
    input.value = "";
    await openFriendsDialog();
    showToast("Friend added to your list.");
  } catch (exception) {
    error.textContent = exception.message;
    error.hidden = false;
  }
});
document.querySelector("#account-sign-out").addEventListener("click", () => {
  window.friendSharing.signOut();
  document.querySelector("#friends-dialog").close();
  showToast("You have signed out.");
});
document.querySelector("#close-share-friends-dialog").addEventListener("click", () => {
  pendingShareAlbumId = null;
  document.querySelector("#share-friends-dialog").close();
});
document.querySelector("#cancel-share-friends").addEventListener("click", () => {
  pendingShareAlbumId = null;
  document.querySelector("#share-friends-dialog").close();
});
document.querySelector("#confirm-share-friends").addEventListener("click", saveFriendAlbumAccess);
document.querySelector("#manage-friends-from-share").addEventListener("click", async () => {
  document.querySelector("#share-friends-dialog").close();
  await openFriendsDialog();
});

document.querySelector("#new-album-button").addEventListener("click", () => openAlbumDialog("new"));
document.querySelector("#rename-album-button").addEventListener("click", () => openAlbumDialog("rename"));
document.querySelector("#album-visibility").addEventListener("change", updateAlbumPrivacyHint);
document.querySelector("#close-album-dialog").addEventListener("click", () => albumDialog.close());
document.querySelector("#cancel-album-dialog").addEventListener("click", () => albumDialog.close());
albumDialog.addEventListener("click", (event) => {
  if (event.target === albumDialog) albumDialog.close();
});

document.querySelector("#album-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = document.querySelector("#album-name").value.trim();
  if (!name) return;
  if (albumDialogMode === "new") {
    if (getAlbumCount() >= MAX_ALBUMS) {
      showToast("This device and board have reached the album limit.");
      return;
    }
    const album = createAlbum(name, "custom");
    if (document.querySelector("#album-visibility").value === "private") {
      if (!privateStorageAvailable) {
        showToast("Private albums aren't available in this browser.");
        return;
      }
      const nextPrivateAlbums = [...privateAlbums, album];
      try {
        await persistPrivateAlbums(nextPrivateAlbums);
      } catch (error) {
        console.error("Couldn't create a private album on this device.", error);
        showToast("Couldn't save a private album on this device.");
        return;
      }
      privateAlbums = nextPrivateAlbums;
      activeAlbumId = album.id;
      items = album.items;
      saveActiveAlbumSelection();
      albumDialog.close();
      render();
      setCurrentSavedStatus();
      showToast("Private album created on this device only.");
      return;
    }
    albums.push(album);
    activeAlbumId = album.id;
    items = album.items;
  } else {
    const activeAlbum = getActiveAlbum();
    const previousName = activeAlbum.name;
    activeAlbum.name = name;
    if (isSelectiveAlbum()) {
      try {
        const selectedFriends = Object.keys(activeAlbum.readers || {})
          .filter((uid) => uid !== currentAccount.uid);
        const updatedAlbum = await window.friendSharing.shareAlbum(boardId, activeAlbum, selectedFriends);
        selectiveAlbums = [...selectiveAlbums.filter((entry) => entry.id !== updatedAlbum.id), {
          ...updatedAlbum, boardId, isSelectiveShare: true, canPost: true
        }];
      } catch (error) {
        activeAlbum.name = previousName;
        showToast("Couldn't update the shared album name.");
        console.error("Couldn't rename a friend-only album.", error);
        return;
      }
    }
  }
  if (albumDialogMode === "new" || !isSelectiveAlbum()) saveItems();
  render();
  albumDialog.close();
  showToast(albumDialogMode === "new" ? "Your new album is ready." : "Album name updated.");
});

document.querySelector("#new-month-button").addEventListener("click", () => {
  if (getAlbumCount() >= MAX_ALBUMS) {
    showToast("This device and board have reached the album limit.");
    return;
  }
  const now = new Date();
  const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const existing = albums.find((album) => album.kind === "month" && album.monthKey === monthKey);
  if (existing) {
    selectAlbum(existing.id);
    showToast("This month's album is already here.");
    return;
  }
  const monthName = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(now);
  const album = createAlbum(monthName, "month", [], monthKey);
  albums.push(album);
  activeAlbumId = album.id;
  items = album.items;
  saveItems();
  render();
  showToast(`${monthName} album created. Add some photos or notes.`);
});

document.querySelector("#profile-button").addEventListener("click", () => {
  document.querySelector("#profile-name").value = displayName;
  profileDialog.showModal();
  document.querySelector("#profile-name").focus();
});
document.querySelector("#close-profile-dialog").addEventListener("click", () => profileDialog.close());
profileDialog.addEventListener("click", (event) => {
  if (event.target === profileDialog) profileDialog.close();
});
document.querySelector("#profile-form").addEventListener("submit", (event) => {
  event.preventDefault();
  displayName = document.querySelector("#profile-name").value.trim().slice(0, 32);
  try {
    localStorage.setItem(profileNameStorageKey, displayName);
  } catch (error) {
    console.warn("Couldn't save your display name.", error);
  }
  updateProfileButton();
  registerCurrentMember();
  profileDialog.close();
  showToast(`Friends will see you as ${displayName}.`);
});

document.querySelector("#close-comment-dialog").addEventListener("click", () => commentDialog.close());
commentDialog.addEventListener("click", (event) => {
  if (event.target === commentDialog) commentDialog.close();
});
document.querySelector("#comment-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (isSelectiveAlbum() && !getActiveAlbum().canPost) {
    showToast("You can view this album but can't post to it.");
    return;
  }
  const image = items.find((item) => item.id === commentingImageId && item.type === "image");
  const text = document.querySelector("#comment-text").value.trim();
  if (!image || !text) return;
  image.comments = image.comments || [];
  if (image.comments.length >= MAX_COMMENTS_PER_PHOTO) {
    showToast("This photo has reached its comment limit.");
    return;
  }
  image.comments.push({
    id: crypto.randomUUID(),
    text,
    author: displayName || "A friend"
  });
  saveItems();
  render();
  commentDialog.close();
  showToast("Your comment was added.");
});

document.querySelector("#install-help-button").addEventListener("click", () => installDialog.showModal());
document.querySelector("#close-install-dialog").addEventListener("click", () => installDialog.close());
installDialog.addEventListener("click", (event) => {
  if (event.target === installDialog) installDialog.close();
});

document.querySelectorAll(".swatch").forEach((swatch) => {
  swatch.addEventListener("click", () => {
    applyTheme(swatch.dataset.theme);
    try {
      localStorage.setItem(themeStorageKey, swatch.dataset.theme);
    } catch (error) {
      console.warn("Couldn't save the board color.", error);
    }
    saveItems(true);
  });
});

function updateSelectiveAlbums(nextAlbums) {
  const activeWasSelective = isSelectiveAlbum();
  selectiveAlbums = nextAlbums.filter((album) => album && album.boardId === boardId);
  const updatedActiveAlbum = selectiveAlbums.find((album) => album.id === activeAlbumId);
  if (updatedActiveAlbum) {
    items = updatedActiveAlbum.items;
    render();
    setCurrentSavedStatus();
  } else if (activeWasSelective || !findAlbum(activeAlbumId)) {
    activeAlbumId = albums[0]?.id || privateAlbums[0]?.id || selectiveAlbums[0]?.id;
    items = getActiveAlbum().items;
    render();
    setCurrentSavedStatus();
  } else {
    renderAlbums();
  }
}

function updateAccount(user) {
  const previousUid = currentAccount?.uid;
  const hadSelectiveAlbum = isSelectiveAlbum();
  currentAccount = user;
  if (previousUid !== user?.uid) {
    selectiveAlbums = [];
    if (hadSelectiveAlbum) {
      activeAlbumId = albums[0]?.id || privateAlbums[0]?.id;
      items = getActiveAlbum().items;
      render();
    }
  }
  updateFriendsButton();
}

async function initializeApp() {
  try {
    privateAlbums = await loadPrivateAlbums();
    privateStorageAvailable = true;
  } catch (error) {
    console.error("Private albums couldn't be opened in this browser.", error);
    showToast("Private albums aren't available in this browser.");
  }
  document.querySelector('#album-visibility option[value="private"]').disabled = !privateStorageAvailable;
  updateAlbumPrivacyHint();
  if (!currentAccount?.username && !findAlbum(activeAlbumId)) activeAlbumId = albums[0].id;
  items = getActiveAlbum().items;
  applyTheme(activeTheme);
  updateProfileButton();
  updateFriendsButton();
  render();
  window.friendSharing.start(boardId, {
    onAlbumsChanged: updateSelectiveAlbums,
    onUserChanged: updateAccount,
    onError: (error) => {
      console.error("Friend-only album sync failed.", error);
      setSavedStatus("Friend album sync interrupted", true);
    }
  }).catch((error) => {
    console.error("Couldn't start friend-only album sync.", error);
    setSavedStatus("Friend album sync unavailable", true);
  });
  connectSharedBoard();
}

document.querySelector("#invite-button").disabled = true;
document.querySelector("#invite-button").addEventListener("click", shareBoard);
document.querySelector(".brand").addEventListener("click", (event) => event.preventDefault());
initializeApp();
