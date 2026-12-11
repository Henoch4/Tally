import { useEffect, useState } from "react";
import { api } from "../api.ts";

export type Notification = {
  id: string;
  type: string;
  title: string;
  body: string;
  data: {
    callId?: string;
    tokenSymbol?: string;
    tokenMint?: string;
    priceUsd?: number;
    status?: string;
  } | null;
  read: boolean;
  createdAt: number;
};

type Props = {
  unreadCount: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  notifications: Notification[];
  onRead: (id: string) => void;
  onReadAll: () => void;
  onOpenNotification: (id: string) => void;
};

function typeLabel(type: string): string {
  switch (type) {
    case "call_target":
      return "Target hit";
    case "call_invalidation":
      return "Invalidation hit";
    case "call_exit":
      return "Call exited";
    case "call_new":
      return "New call";
    case "buy_fill":
      return "Buy filled";
    case "buy_partial":
      return "Buy partially filled";
    default:
      return "Update";
  }
}

export default function NotificationBell({
  unreadCount,
  open,
  onOpenChange,
  notifications,
  onRead,
  onReadAll,
  onOpenNotification,
}: Props) {
  const [refreshing, setRefreshing] = useState(false);

  const handleReadAll = async () => {
    setRefreshing(true);
    try {
      await onReadAll();
    } finally {
      setRefreshing(false);
    }
  };

  const typeIcon = (type: string) => {
    switch (type) {
      case "call_target":
        return <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" />;
      case "call_invalidation":
        return <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2Zm1 15h-2v-6h2v6Zm0-8h-2V7h2v2Z" />;
      case "call_exit":
        return <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" />;
      default:
        return <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" />;
    }
  };

  const timeAgo = (ts: number): string => {
    const sec = Math.floor((Date.now() - ts) / 1000);
    if (sec < 60) return "just now";
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}m ago`;
    const h = Math.floor(min / 60);
    if (h < 24) return `${h}h ago`;
    return `${Math.floor(h / 24)}d ago`;
  };

  return (
    <>
      <button
        type="button"
        className="pill neutral pr"
        style={{ border: 0, cursor: "pointer", minHeight: 44, position: "relative" }}
        onClick={() => onOpenChange(!open)}
        title="Notifications"
        aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ""}`}
      >
        <svg viewBox="0 0 24 24" style={{ width: 22, height: 22 }}>
          {typeIcon(notifications.length > 0 ? notifications[0]!.type : "call_target")}
        </svg>
        {unreadCount > 0 && (
          <span
            style={{
              position: "absolute",
              top: 2,
              right: 2,
              width: 10,
              height: 10,
              background: "#FF5468",
              borderRadius: "50%",
              border: "2px solid #0a0a0a",
              fontSize: 9,
              fontWeight: 800,
              color: "#fff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="scrim" onClick={() => onOpenChange(false)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label="Notifications">
            <div className="grab" />
            <div style={{ padding: 16, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 className="pt" style={{ margin: 0, fontSize: 20 }}>
                Notifications
              </h2>
              {unreadCount > 0 && (
                <button
                  type="button"
                  className="btn dk pr"
                  onClick={handleReadAll}
                  disabled={refreshing}
                  style={{ minHeight: 40 }}
                >
                  {refreshing ? "…" : "Mark all read"}
                </button>
              )}
            </div>
            <div style={{ padding: "0 16px 16px", maxHeight: 400, overflowY: "auto" }}>
              {notifications.length === 0 ? (
                <p className="mu" style={{ textAlign: "center", padding: "40px 0" }}>
                  No notifications yet.
                </p>
              ) : (
                notifications.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => onOpenNotification(n.id)}
                    style={{
                      display: "flex",
                      gap: 10,
                      padding: 10,
                      borderBottom: "1px solid var(--color-ln)",
                      background: n.read ? "transparent" : "var(--color-s2)",
                      border: 0,
                      cursor: "pointer",
                      textAlign: "left",
                      width: "100%",
                    }}
                  >
                    <div
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 8,
                        background: n.type === "call_target" ? "rgba(45,211,111,.15)" : "rgba(255,84,104,.15)",
                        color: n.type === "call_target" ? "#2DD36F" : "#FF5468",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      <svg viewBox="0 0 24 24" style={{ width: 16, height: 16, fill: "currentColor" }}>
                        {typeIcon(n.type)}
                      </svg>
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: "var(--color-ink)" }}>
                        {typeLabel(n.type)}
                      </div>
                      <div style={{ fontSize: 11, opacity: 0.7, marginTop: 2 }}>
                        {n.title}
                      </div>
                      <div style={{ fontSize: 11, opacity: 0.5, marginTop: 4 }}>
                        {n.body}
                      </div>
                      <div style={{ fontSize: 10, opacity: 0.4, marginTop: 6 }}>
                        {timeAgo(n.createdAt)}
                      </div>
                    </div>
                    {!n.read && (
                      <span style={{ fontSize: 10, opacity: 0.5 }}>new</span>
                    )}
                  </button>
                ))
              )}
            </div>
            <div style={{ padding: "8px 16px 16px", borderTop: "1px solid var(--color-ln)" }}>
              <button
                type="button"
                className="btn dk pr"
                onClick={() => onOpenChange(false)}
                style={{ width: "100%", minHeight: 44 }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
