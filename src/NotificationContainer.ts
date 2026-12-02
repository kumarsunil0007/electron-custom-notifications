import {
  BrowserWindow,
  BrowserWindowConstructorOptions,
  IpcMainEvent,
  ipcMain,
} from "electron";
import * as path from "path";
import Notification from "./Notification";

/**
 * Container where Notifications are pushed into.
 *
 * @class NotificationContainer
 */
class NotificationContainer {
  /**
   * The container's width.
   * @default 300
   *
   * @static
   * @memberof NotificationContainer
   */
  public static CONTAINER_WIDTH: number = 300;
  /**
   * Custom CSS styles to add to the container HTML.
   *
   * @static
   * @type {string}
   * @memberof NotificationContainer
   */
  public static CUSTOM_STYLES: string;
  /**
   * Determines if the container window has been loaded.
   *
   * @type {boolean}
   * @memberof NotificationContainer
   */
  public ready: boolean = false;
  /**
   * Collection of Notifications that are currently inside
   * the container.
   *
   * @private
   * @type {Notification[]}
   * @memberof NotificationContainer
   */
  public notifications: Notification[] = [];
  /**
   * The Electron BrowserWindow for this container.
   *
   * @private
   * @type {BrowserWindow}
   * @memberof NotificationContainer
   */
  private window: BrowserWindow | null;
  /**
   * Creates an instance of NotificationContainer.
   * @memberof NotificationContainer
   */
  constructor(devTools = false) {
    let options: BrowserWindowConstructorOptions = {};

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

    this.window = new BrowserWindow(options);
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
    const fromContainer = (e: IpcMainEvent) => e.sender === contents;
    const find = (id: unknown) =>
      this.notifications.find((notification) => notification.id === id);
    const listeners: Record<string, (e: IpcMainEvent, ...args: any[]) => void> = {
      "notification-clicked": (e, data) => {
        if (!fromContainer(e)) return;
        const id = data && typeof data === "object" ? data.id : data;
        const action =
          data && typeof data === "object" && typeof data.action === "string"
            ? data.action
            : null;
        const notification = find(id);
        if (notification) notification.emit("click", action);
      },
      "delete-clicked": (e, id) => {
        if (!fromContainer(e)) return;
        const notification = find(id);
        if (notification) notification.emit("deleted");
      },
      "notification-closed": (e, id) => {
        if (!fromContainer(e)) return;
        const notification = find(id);
        if (notification) this.removeNotification(notification);
      },
      "make-clickable": (e) => {
        if (!fromContainer(e)) return;
        this.window && this.window.setIgnoreMouseEvents(false);
      },
      "make-unclickable": (e) => {
        if (!fromContainer(e)) return;
        this.window && this.window.setIgnoreMouseEvents(true, { forward: true });
      },
    };
    for (const [channel, listener] of Object.entries(listeners)) {
      ipcMain.on(channel, listener);
    }

    this.window.webContents.on("did-finish-load", () => {
      this.ready = true;
      if (NotificationContainer.CUSTOM_STYLES) {
        this.window &&
          this.window.webContents.send(
            "custom-styles",
            NotificationContainer.CUSTOM_STYLES,
          );
      }
      this.notifications.forEach(this.displayNotification);
    });

    this.window.on("closed", () => {
      for (const [channel, listener] of Object.entries(listeners)) {
        ipcMain.removeListener(channel, listener);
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
  public addNotification(notification: Notification) {
    if (this.ready) {
      this.displayNotification(notification);
    }

    this.notifications.push(notification);
  }

  /**
   * Displays the notification visually.
   *
   * @private
   * @param {Notification} notification
   * @memberof NotificationContainer
   */
  private displayNotification = (notification: Notification) => {
    this.window &&
      this.window.webContents.send(
        "notification-add",
        notification.getSource(),
      );
    notification.emit("display");
    if (notification.options.timeout) {
      setTimeout(() => {
        notification.close();
      }, notification.options.timeout);
    }
  };

  /**
   * Removes a notification logically (notifications[]) and
   * physically (DOM Element).
   *
   * @param {Notification} notification
   * @memberof NotificationContainer
   */
  public removeNotification(notification: Notification) {
    this.notifications.splice(this.notifications.indexOf(notification), 1);
    this.window &&
      this.window.webContents.send("notification-remove", notification.id);
    this.window?.close();
    notification.emit("close");
  }

  /**
   * Destroys the container.
   *
   * @memberof NotificationContainer
   */
  public dispose() {
    this.window && this.window.close();
  }
}

export default NotificationContainer;
