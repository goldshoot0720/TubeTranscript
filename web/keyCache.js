async function database() {
  if (!window.crypto?.subtle) throw new Error("Web Crypto unavailable");
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open("TubeTranscript-key-cache", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("keys");
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  db.onversionchange = () => db.close();
  return db;
}

// Upgrade earlier timed records atomically before making the stored value available.
async function access(operation) {
  const connection = await database();
  try {
    return await new Promise((resolve, reject) => {
      const tx = connection.transaction("keys", "readwrite");
      const store = tx.objectStore("keys");
      let record;
      operation(store, value => { record = value; });
      tx.oncomplete = () => resolve(record);
      tx.onabort = () => reject(tx.error);
    });
  } finally { connection.close(); }
}

export async function readKey(service = "AssemblyAI") {
  const record = await access((store, found) => {
    const read = store.get(service);
    read.onsuccess = () => {
      const item = read.result;
      if (!item) return;
      if (item.expiresAt !== undefined) {
        if (item.expiresAt <= Date.now()) { store.delete("AssemblyAI"); return; }
        delete item.expiresAt;
        store.put(item, "AssemblyAI");
      }
      found(item);
    };
  });
  if (!record) return null;
  const plain = await crypto.subtle.decrypt({name:"AES-GCM", iv:record.iv}, record.wrappingKey, record.encrypted);
  return new TextDecoder().decode(plain);
}

export async function storeKey(key, { onlyIfAbsent = false, service = "AssemblyAI" } = {}) {
  const wrappingKey = await crypto.subtle.generateKey({name:"AES-GCM", length:256}, false, ["encrypt", "decrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({name:"AES-GCM", iv}, wrappingKey, new TextEncoder().encode(key));
  const record = {wrappingKey, iv, encrypted};
  await access(store => {
    if (onlyIfAbsent) {
      const check = store.getKey(service);
      check.onsuccess = () => { if (check.result === undefined) store.put(record, service); };
    } else store.put(record, service);
  });
}

export const forgetKey = (service = "AssemblyAI") => access(store => store.delete(service));
