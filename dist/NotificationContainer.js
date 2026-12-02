"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const path = __importStar(require("path"));
/**
 * Container where Notifications are pushed into.
 *
 * @class NotificationContainer
 */
class NotificationContainer {
    /**
     * Creates an instance of NotificationContainer.
     * @memberof NotificationContainer
     */
    constructor(devTools = false) {
        /**
         * Determines if the container window has been loaded.
         *
         * @type {boolean}
         * @memberof NotificationContainer
         */
        this.ready = false;
        /**
         * Collection of Notifications that are currently inside
         * the container.
         *
         * @private
         * @type {Notification[]}
         * @memberof NotificationContainer
         */
        this.notifications = [];
        /**
         * Displays the notification visually.
         *
         * @private
         * @param {Notification} notification
         * @memberof NotificationContainer
         */
        this.displayNotification = (notification) => {
            this.window &&
                this.window.webContents.send("notification-add", notification.getSource());
            notification.emit("display");
            if (notification.options.timeout) {
                setTimeout(() => {
                    notification.close();
                }, notification.options.timeout);
            }
        };
        let options = {};
        const display = require("electron").screen.getPrimaryDisplay();
        const displayWidth = display.workArea.x + display.workAreaSize.width;
        const displayHeight = display.workArea.y + display.workAreaSize.height;
        options.height = displayHeight;
        options.width = NotificationContainer.CONTAINER_WIDTH;
        options.alwaysOnTop = true;
        options.skipTaskbar = true;
        options.resizable = false;
        options.minimizable = false;
        options.fullscreenable = false;
        options.focusable = false;
        options.show = false;
        options.frame = false;
        options.transparent = true;
        options.x = displayWidth - NotificationContainer.CONTAINER_WIDTH;
        options.y = 0;
        // The container page runs sandboxed and isolated, without Node: notification content is
        // HTML from the caller, so a mistake there must not reach Node or the app's IPC. The
        // preload exposes only the container's own channels (window.notificationIpc).
        options.webPreferences = {
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            nodeIntegrationInWorker: false,
            nodeIntegrationInSubFrames: false,
            webSecurity: true,
            allowRunningInsecureContent: false,
            webviewTag: false,
            spellcheck: false,
            devTools: Boolean(devTools),
            preload: path.join(__dirname, "preload.js"),
        };
        this.window = new electron_1.BrowserWindow(options);
        this.window.setVisibleOnAllWorkspaces(true);
        // The page ships with the package (inside the app's asar archive when packaged).
        const contents = this.window.webContents;
        contents.setWindowOpenHandler(() => ({ action: "deny" }));
        contents.on("will-navigate", (event) => event.preventDefault());
        contents.on("will-attach-webview", (event) => event.preventDefault());
        this.window.loadFile(path.join(__dirname, "container.html"));
        this.window.setIgnoreMouseEvents(true, { forward: true });
        this.window.showInactive();
        if (devTools) {
            this.window.webContents.openDevTools({ mode: "detach" });
        }
        // Messages are taken from this container's page only, and the listeners go away with it.
        const fromContainer = (e) => e.sender === contents;
        const find = (id) => this.notifications.find((notification) => notification.id === id);
        const listeners = {
            "notification-clicked": (e, data) => {
                if (!fromContainer(e))
                    return;
                const id = data && typeof data === "object" ? data.id : data;
                const action = data && typeof data === "object" && typeof data.action === "string"
                    ? data.action
                    : null;
                const notification = find(id);
                if (notification)
                    notification.emit("click", action);
            },
            "delete-clicked": (e, id) => {
                if (!fromContainer(e))
                    return;
                const notification = find(id);
                if (notification)
                    notification.emit("deleted");
            },
            "notification-closed": (e, id) => {
                if (!fromContainer(e))
                    return;
                const notification = find(id);
                if (notification)
                    this.removeNotification(notification);
            },
            "make-clickable": (e) => {
                if (!fromContainer(e))
                    return;
                this.window && this.window.setIgnoreMouseEvents(false);
            },
            "make-unclickable": (e) => {
                if (!fromContainer(e))
                    return;
                this.window && this.window.setIgnoreMouseEvents(true, { forward: true });
            },
        };
        for (const [channel, listener] of Object.entries(listeners)) {
            electron_1.ipcMain.on(channel, listener);
        }
        this.window.webContents.on("did-finish-load", () => {
            this.ready = true;
            if (NotificationContainer.CUSTOM_STYLES) {
                this.window &&
                    this.window.webContents.send("custom-styles", NotificationContainer.CUSTOM_STYLES);
            }
            this.notifications.forEach(this.displayNotification);
        });
        this.window.on("closed", () => {
            for (const [channel, listener] of Object.entries(listeners)) {
                electron_1.ipcMain.removeListener(channel, listener);
            }
            this.window = null;
        });
    }
    /**
     * Adds a notification logically (notifications[]) and
     * physically (DOM Element).
     *
     * @param {Notification} notification
     * @memberof NotificationContainer
     */
    addNotification(notification) {
        if (this.ready) {
            this.displayNotification(notification);
        }
        this.notifications.push(notification);
    }
    /**
     * Removes a notification logically (notifications[]) and
     * physically (DOM Element).
     *
     * @param {Notification} notification
     * @memberof NotificationContainer
     */
    removeNotification(notification) {
        var _a;
        this.notifications.splice(this.notifications.indexOf(notification), 1);
        this.window &&
            this.window.webContents.send("notification-remove", notification.id);
        (_a = this.window) === null || _a === void 0 ? void 0 : _a.close();
        notification.emit("close");
    }
    /**
     * Destroys the container.
     *
     * @memberof NotificationContainer
     */
    dispose() {
        this.window && this.window.close();
    }
}
/**
 * The container's width.
 * @default 300
 *
 * @static
 * @memberof NotificationContainer
 */
NotificationContainer.CONTAINER_WIDTH = 300;
exports.default = NotificationContainer;
//# sourceMappingURL=NotificationContainer.js.map