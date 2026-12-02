"use strict";
// Preload of the notification container (sandboxed, contextIsolation). The page gets
// window.notificationIpc with the container's own channels only; the listener receives the
// payload, never the IpcRendererEvent.
(() => {
    const { contextBridge, ipcRenderer } = require("electron");
    const SEND = [
        "notification-clicked",
        "delete-clicked",
        "notification-closed",
        "make-clickable",
        "make-unclickable",
    ];
    const RECEIVE = ["notification-add", "notification-remove", "custom-styles"];
    contextBridge.exposeInMainWorld("notificationIpc", Object.freeze({
        send(channel, ...args) {
            if (SEND.includes(channel))
                ipcRenderer.send(channel, ...args);
        },
        on(channel, listener) {
            if (!RECEIVE.includes(channel) || typeof listener !== "function")
                return;
            ipcRenderer.on(channel, (_event, ...args) => listener(null, ...args));
        },
    }));
})();
//# sourceMappingURL=preload.js.map