(() => {
  const API_KEY = "AIzaSyDk90fYtWG_1X5XsX5197B-2lykMsRQEEY";
  const DATABASE_URL = "https://little-things-aaa98-default-rtdb.europe-west1.firebasedatabase.app";
  const SESSION_KEY = "little-things-account-v1";
  const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;
  const AUTH_URL = "https://identitytoolkit.googleapis.com/v1";
  const TOKEN_URL = "https://securetoken.googleapis.com/v1";
  let session = loadSession();
  let activeBoardId = null;
  let callbacks = { onAlbumsChanged: () => {}, onError: () => {}, onUserChanged: () => {} };
  let accountEvents;
  let albumEvents = new Map();
  let refreshTimer;

  function loadSession() {
    try {
      const saved = JSON.parse(localStorage.getItem(SESSION_KEY));
      return saved && typeof saved.uid === "string" && typeof saved.idToken === "string"
        && typeof saved.refreshToken === "string" ? saved : null;
    } catch (error) {
      console.warn("Couldn't load the saved account session.", error);
      return null;
    }
  }

  function saveSession() {
    try {
      if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      else localStorage.removeItem(SESSION_KEY);
    } catch (error) {
      throw new Error("This browser couldn't save your sign-in. Enable site storage and try again.", { cause: error });
    }
  }

  function currentUser() {
    if (!session) return null;
    return { uid: session.uid, email: session.email || "", username: session.username || "" };
  }

  async function responseJson(response) {
    let data = null;
    try {
      data = await response.json();
    } catch {
      if (!response.ok) throw new Error(`Firebase returned HTTP ${response.status}.`);
    }
    if (!response.ok) {
      const detail = typeof data === "string" ? data : data && data.error && data.error.message;
      throw new Error(detail || `Firebase returned HTTP ${response.status}.`);
    }
    return data;
  }

  async function authRequest(endpoint, body) {
    const response = await fetch(`${AUTH_URL}/${endpoint}?key=${encodeURIComponent(API_KEY)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    return responseJson(response);
  }

  async function idToken(forceRefresh = false) {
    if (!session) throw new Error("Sign in to continue.");
    if (!forceRefresh && session.expiresAt > Date.now() + 60_000) return session.idToken;
    const response = await fetch(`${TOKEN_URL}/token?key=${encodeURIComponent(API_KEY)}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: session.refreshToken })
    });
    const tokenData = await responseJson(response);
    session = {
      ...session,
      idToken: tokenData.id_token,
      refreshToken: tokenData.refresh_token || session.refreshToken,
      expiresAt: Date.now() + Number(tokenData.expires_in) * 1000
    };
    saveSession();
    return session.idToken;
  }

  function databasePath(path) {
    return path.split("/").map(encodeURIComponent).join("/");
  }

  async function databaseRequest(path, method = "GET", data) {
    const token = await idToken();
    const encodedPath = path ? `/${databasePath(path)}` : "/";
    const url = `${DATABASE_URL}${encodedPath}.json?auth=${encodeURIComponent(token)}`;
    const options = { method, headers: {} };
    if (data !== undefined) {
      options.headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(data);
    }
    const response = await fetch(url, options);
    return responseJson(response);
  }

  function establishSession(authData, username = "") {
    session = {
      uid: authData.localId,
      email: authData.email || "",
      username,
      idToken: authData.idToken,
      refreshToken: authData.refreshToken,
      expiresAt: Date.now() + Number(authData.expiresIn) * 1000
    };
    saveSession();
    callbacks.onUserChanged(currentUser());
  }

  async function signUp(email, password) {
    const authData = await authRequest("accounts:signUp", {
      email: email.trim(),
      password,
      returnSecureToken: true
    });
    establishSession(authData);
    startRefreshTimer();
  }

  async function signIn(email, password) {
    const authData = await authRequest("accounts:signInWithPassword", {
      email: email.trim(),
      password,
      returnSecureToken: true
    });
    establishSession(authData);
    try {
      const profile = await databaseRequest(`profiles/${session.uid}`);
      session.username = profile && typeof profile.username === "string" ? profile.username : "";
      saveSession();
    } catch (error) {
      signOut();
      throw error;
    }
    startRefreshTimer();
    if (activeBoardId) await start(activeBoardId, callbacks);
    callbacks.onUserChanged(currentUser());
  }

  async function setUsername(value) {
    if (!session) throw new Error("Sign in before choosing a username.");
    const username = value.trim().toLowerCase();
    if (!USERNAME_PATTERN.test(username)) throw new Error("Use 3–20 letters, numbers, or underscores.");
    const existingUid = await databaseRequest(`usernames/${username}`);
    if (existingUid && existingUid !== session.uid) throw new Error("That username is already taken.");
    await databaseRequest(`usernames/${username}`, "PUT", session.uid);
    await databaseRequest(`profiles/${session.uid}`, "PUT", { username, updatedAt: Date.now() });
    session.username = username;
    saveSession();
    callbacks.onUserChanged(currentUser());
    if (activeBoardId) await start(activeBoardId, callbacks);
  }

  function closeStreams() {
    if (accountEvents) accountEvents.close();
    accountEvents = null;
    for (const source of albumEvents.values()) source.close();
    albumEvents.clear();
    clearTimeout(refreshTimer);
  }

  function signOut() {
    closeStreams();
    session = null;
    saveSession();
    callbacks.onAlbumsChanged([]);
    callbacks.onUserChanged(null);
  }

  async function getFriends() {
    if (!session || !session.username) throw new Error("Sign in and choose a username first.");
    const data = await databaseRequest(`contacts/${session.uid}`);
    return Object.values(data || {}).filter((friend) => friend && typeof friend.uid === "string"
      && typeof friend.username === "string").sort((a, b) => a.username.localeCompare(b.username));
  }

  async function addFriend(value) {
    if (!session || !session.username) throw new Error("Sign in and choose a username first.");
    const username = value.trim().toLowerCase();
    if (!USERNAME_PATTERN.test(username)) throw new Error("Enter a username with 3–20 letters, numbers, or underscores.");
    if (username === session.username) throw new Error("You can't add your own account.");
    const uid = await databaseRequest(`usernames/${username}`);
    if (typeof uid !== "string") throw new Error("We couldn't find an account with that username.");
    const existing = await databaseRequest(`contacts/${session.uid}/${uid}`);
    if (existing) throw new Error("That friend is already in your list.");
    const friend = { uid, username, addedAt: Date.now() };
    await databaseRequest(`contacts/${session.uid}/${uid}`, "PUT", friend);
    return friend;
  }

  function indexPath(uid, boardId, albumId) {
    return `accountAlbums/${uid}/${boardId}/${albumId}`;
  }

  function albumPath(boardId, albumId) {
    return `selectiveAlbums/${boardId}/${albumId}`;
  }

  function shareIndex(album, boardId) {
    return {
      boardId,
      albumId: album.id,
      name: album.name,
      ownerUid: session.uid
    };
  }

  async function shareAlbum(boardId, album, friendUids) {
    if (!session || !session.username) throw new Error("Sign in and choose a username before sharing.");
    const selected = [...new Set(friendUids)].filter((uid) => uid !== session.uid);
    if (!selected.length) throw new Error("Choose at least one friend to share this album with.");
    const path = albumPath(boardId, album.id);
    const existing = await databaseRequest(path);
    if (existing && existing.ownerUid !== session.uid) throw new Error("You don't own this shared album.");
    const previousMembers = new Set(Object.keys((existing && existing.readers) || {}));
    const members = new Set([session.uid, ...selected]);
    const nextAlbum = {
      ...(existing || {}),
      id: album.id,
      boardId,
      ownerUid: session.uid,
      name: album.name,
      kind: album.kind,
      monthKey: album.monthKey || null,
      readers: Object.fromEntries([...members].map((uid) => [uid, true])),
      writers: Object.fromEntries([...members].map((uid) => [uid, true])),
      items: Array.isArray(album.items) ? album.items : [],
      updatedAt: Date.now()
    };
    await databaseRequest(path, "PUT", nextAlbum);
    const updates = {
      [indexPath(session.uid, boardId, album.id)]: shareIndex(nextAlbum, boardId)
    };
    for (const uid of selected) {
      updates[indexPath(uid, boardId, album.id)] = shareIndex(nextAlbum, boardId);
    }
    for (const uid of previousMembers) {
      if (!members.has(uid)) updates[indexPath(uid, boardId, album.id)] = null;
    }
    try {
      await databaseRequest("", "PATCH", updates);
    } catch (error) {
      throw new Error(`Album access was saved, but its friend list may need refreshing: ${error.message}`, { cause: error });
    }

    await start(boardId, callbacks);
    return nextAlbum;
  }

  async function deleteAlbum(boardId, albumId) {
    if (!session) throw new Error("Sign in to manage this album.");
    const path = albumPath(boardId, albumId);
    const album = await databaseRequest(path);
    if (!album || album.ownerUid !== session.uid) throw new Error("You don't own this shared album.");
    const members = new Set([session.uid, ...Object.keys(album.readers || {})]);
    const updates = { [path]: null };
    for (const uid of members) updates[indexPath(uid, boardId, albumId)] = null;
    await databaseRequest("", "PATCH", updates);
    await start(boardId, callbacks);
    return album;
  }

  async function loadAlbums(boardId) {
    if (!session || !session.username) return [];
    const index = await databaseRequest(`accountAlbums/${session.uid}/${boardId}`);
    const entries = Object.values(index || {});
    const loaded = await Promise.all(entries.map(async (entry) => {
      if (!entry || entry.boardId !== boardId || typeof entry.albumId !== "string") return null;
      const album = await databaseRequest(albumPath(boardId, entry.albumId));
      if (!album) return null;
      return {
        ...album,
        id: entry.albumId,
        boardId,
        items: Array.isArray(album.items) ? album.items : [],
        isSelectiveShare: true,
        canPost: album.ownerUid === session.uid || album.writers?.[session.uid] === true
      };
    }));
    return loaded.filter(Boolean);
  }

  function eventUrl(path, token) {
    return `${DATABASE_URL}/${databasePath(path)}.json?auth=${encodeURIComponent(token)}`;
  }

  function emitAlbums(albums) {
    callbacks.onAlbumsChanged(albums);
  }

  async function refreshAlbumsAndStreams() {
    if (!session || !session.username || !activeBoardId) {
      emitAlbums([]);
      return;
    }
    const albums = await loadAlbums(activeBoardId);
    const nextIds = new Set(albums.map((album) => album.id));
    for (const [id, source] of albumEvents) {
      if (!nextIds.has(id)) {
        source.close();
        albumEvents.delete(id);
      }
    }
    emitAlbums(albums);
    const token = await idToken();
    for (const album of albums) {
      if (albumEvents.has(album.id)) continue;
      const source = new EventSource(eventUrl(albumPath(activeBoardId, album.id), token));
      source.addEventListener("put", (event) => updateAlbumFromEvent(album.id, event));
      source.addEventListener("patch", (event) => updateAlbumFromEvent(album.id, event));
      source.addEventListener("cancel", () => callbacks.onError(new Error("Firebase denied access to a shared album.")));
      source.onerror = () => callbacks.onError(new Error("A shared album connection was interrupted."));
      albumEvents.set(album.id, source);
    }
  }

  function updateAlbumFromEvent(id, event) {
    let update;
    try {
      update = JSON.parse(event.data);
    } catch (error) {
      callbacks.onError(new Error("A shared album update could not be read.", { cause: error }));
      return;
    }
    if (update.path === "/" && !update.data) {
      albumEvents.get(id)?.close();
      albumEvents.delete(id);
      refreshAlbumsAndStreams().catch((error) => callbacks.onError(error));
      return;
    }
    refreshAlbumsAndStreams().catch((error) => callbacks.onError(error));
  }

  function startRefreshTimer() {
    clearTimeout(refreshTimer);
    if (!session) return;
    const delay = Math.max(1000, session.expiresAt - Date.now() - 60_000);
    refreshTimer = setTimeout(async () => {
      try {
        await idToken(true);
        await start(activeBoardId, callbacks);
      } catch (error) {
        callbacks.onError(new Error("Your sign-in expired. Sign in again to sync friend albums.", { cause: error }));
      }
    }, delay);
  }

  async function start(boardId, nextCallbacks = callbacks) {
    callbacks = { ...callbacks, ...nextCallbacks };
    activeBoardId = boardId;
    closeStreams();
    if (!session || !session.username) {
      emitAlbums([]);
      return;
    }
    await refreshAlbumsAndStreams();
    const token = await idToken();
    accountEvents = new EventSource(eventUrl(`accountAlbums/${session.uid}/${boardId}`, token));
    accountEvents.addEventListener("put", () => refreshAlbumsAndStreams().catch((error) => callbacks.onError(error)));
    accountEvents.addEventListener("patch", () => refreshAlbumsAndStreams().catch((error) => callbacks.onError(error)));
    accountEvents.addEventListener("cancel", () => callbacks.onError(new Error("Firebase denied access to your friend albums.")));
    accountEvents.onerror = () => callbacks.onError(new Error("Your friend list connection was interrupted."));
    startRefreshTimer();
  }

  async function saveAlbumItems(boardId, albumId, items) {
    if (!session) throw new Error("Sign in to post to this album.");
    await databaseRequest(`${albumPath(boardId, albumId)}/items`, "PUT", items);
  }

  window.friendSharing = {
    currentUser,
    signUp,
    signIn,
    setUsername,
    signOut,
    getFriends,
    addFriend,
    shareAlbum,
    deleteAlbum,
    start,
    saveAlbumItems
  };
})();
