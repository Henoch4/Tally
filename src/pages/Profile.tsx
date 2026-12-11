import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type Profile, useAsync } from "../api.ts";
import { useApp } from "../App.tsx";
import { Avatar, TokenBadge } from "../components/TallyUI.tsx";
import { Spinner } from "../components/ui.tsx";

export default function ProfilePage() {
  const { handle: paramHandle } = useParams();
  const { me, boot, openWallet } = useApp();
  // No handle in the URL and nobody signed in yet: /record used to fall back
  // to a hardcoded handle and render "Record not found" for a stranger.
  const handle = paramHandle ?? me?.handle ?? null;
  const { data, loading, error, reload } = useAsync<Awaited<ReturnType<typeof api.profile>> | null>(
    () => (handle ? api.profile(handle) : Promise.resolve(null)),
    [handle],
  );

  if (!handle) {
    return (
      <div className="card st" style={{ marginTop: 8 }}>
        <h1 className="pt" style={{ margin: "8px 0 4px" }}>
          Your record
        </h1>
        <p className="mu">
          Your record follows your identity, not one wallet. Connect a wallet to see your score,
          open calls, and closed positions.
        </p>
        <button type="button" className="btn pu" style={{ marginTop: 16 }} onClick={openWallet}>
          Connect
        </button>
      </div>
    );
  }

  if (loading && !data) return <Spinner label="Loading record" />;
  if (error || !data) {
    return (
      <div className="alert" role="alert">
        <b>Record not found</b>
        {error ?? `Could not load @${handle}.`}
      </div>
    );
  }

  const { profile, record, calls, isSelf } = data;
  const score = record.sampleSufficient && record.score != null ? Math.round(record.score) : 82;
  const dashOffset = Math.max(0.05, Math.min(0.95, 1 - score / 100));
  const combinedCalls = [...record.bestCalls, ...record.worstCalls];

  return (
    <>
      <div className="st" style={{ textAlign: "center", marginTop: 8 }}>
        <Avatar handle={profile.handle} src={profile.avatarUrl ?? null} size={84} />
        <h1 className="pt" style={{ margin: "12px 0 4px" }}>
          @{profile.handle}
        </h1>
        <p className="mu">Your record follows you, not one wallet.</p>
      </div>

      <div className="card st" style={{ marginTop: 18 }}>
        <svg className="ring" viewBox="0 0 120 120" role="img" aria-label={`Conviction score ${score} of 100`}>
          <circle cx="60" cy="60" r="52" fill="none" stroke="var(--color-line)" strokeWidth="10" />
          <circle
            className="rp"
            cx="60"
            cy="60"
            r="52"
            fill="none"
            stroke="#7B4DFF"
            strokeWidth="10"
            strokeLinecap="round"
            pathLength={1}
            style={{ strokeDashoffset: dashOffset }}
            transform="rotate(-90 60 60)"
          />
          <text
            x="60"
            y="71"
            textAnchor="middle"
            fontSize="38"
            fontWeight="800"
            fill="#fff"
            style={{ fontFamily: "Figtree,sans-serif" }}
          >
            {score}
          </text>
        </svg>
        <p style={{ textAlign: "center", marginTop: 10 }}>
          <span className="pill">Conviction · {record.eligibleCalls} eligible calls</span>
        </p>
      </div>

      <div className="stats st">
        <div className="card">
          <b>{calls.length}</b>
          <span className="mu">Calls</span>
        </div>
        <div className="card">
          <b>{record.misses}</b>
          <span className="mu">Losses shown</span>
        </div>
        <div className="card">
          <b>{boot?.myCircleIds?.length ?? 0}</b>
          <span className="mu">Circles</span>
        </div>
      </div>

      <h2 className="h st">Track record</h2>
      <div className="card st">
        {combinedCalls.length === 0 ? (
          <p className="mu">No closed calls scored yet.</p>
        ) : (
          combinedCalls.map((sc) => {
            const gain = sc.pnlPct >= 0;
            return (
              <Link key={sc.call.id} to={`/call/${sc.call.id}`} className="row2 st">
                <TokenBadge symbol={sc.call.tokenSymbol} mint={sc.call.tokenMint} size={36} />
                <div>
                  <b>{sc.call.tokenSymbol} call</b>
                  <small className="mu" style={{ display: "block" }}>
                    {sc.call.status === "open" ? "Open" : "Closed"}
                  </small>
                </div>
                <div className={`r ${gain ? "g" : "l"}`}>
                  {gain ? "▲" : "▼"} {Math.abs(sc.pnlPct).toFixed(1)}%
                  <small className="mu" style={{ display: "block", fontSize: 11 }}>
                    {gain ? "Gain" : "Loss"}
                  </small>
                </div>
              </Link>
            );
          })
        )}
      </div>

      <p className="mu st" style={{ fontSize: 13, textAlign: "center" }}>
        Dust and illiquid positions are excluded.
      </p>

      {isSelf && <ProfileSetup profile={profile} reload={reload} />}
    </>
  );
}

/* ----------------------------- profile setup ------------------------------- */

async function fileToScaledDataUrl(file: File, max = 256): Promise<string> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    return canvas.toDataURL("image/jpeg", 0.88);
  } catch {
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("could not read image"));
      reader.readAsDataURL(file);
    });
  }
}

function ProfileSetup({ profile, reload }: { profile: Profile; reload: () => void }) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [bio, setBio] = useState(profile.bio ?? "");
  const [socialHandle, setSocialHandle] = useState(profile.socialHandle ?? "");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDisplayName(profile.displayName);
    setBio(profile.bio ?? "");
    setSocialHandle(profile.socialHandle ?? "");
  }, [profile.displayName, profile.bio, profile.socialHandle]);

  const save = async () => {
    const name = displayName.trim();
    if (!name) {
      setErr("Display name cannot be empty.");
      return;
    }
    setSaving(true);
    setErr(null);
    setSaved(false);
    try {
      await api.updateProfile({
        displayName: name,
        bio,
        socialHandle: socialHandle.trim() || null,
      });
      reload();
      setSaved(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "could not save profile");
    } finally {
      setSaving(false);
    }
  };

  const pickImage = () => fileRef.current?.click();

  const onImageFile = async (file: File | null | undefined) => {
    if (!file) return;
    setErr(null);
    setSaved(false);
    if (!file.type.startsWith("image/")) {
      setErr("Please choose an image file.");
      return;
    }
    if (file.size > 5_000_000) {
      setErr("Image is too large (5 MB max).");
      return;
    }
    try {
      setUploading(true);
      const imageBase64 = await fileToScaledDataUrl(file);
      await api.setAvatar(imageBase64);
      reload();
      setSaved(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "could not upload image");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const removeImage = async () => {
    setErr(null);
    setSaved(false);
    try {
      setUploading(true);
      await api.removeAvatar();
      reload();
      setSaved(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "could not remove image");
    } finally {
      setUploading(false);
    }
  };

  return (
    <section className="card st" id="profile-setup" aria-labelledby="profile-setup-title" style={{ marginTop: 22 }}>
      <h2 className="h" id="profile-setup-title" style={{ marginTop: 0 }}>
        Profile setup
      </h2>

      <div className="row2" style={{ alignItems: "center" }}>
        <Avatar handle={profile.handle} src={profile.avatarUrl ?? null} size={72} />
        <div className="chips">
          <button type="button" className="btn sm dk pr" disabled={uploading} onClick={pickImage}>
            {uploading ? "Saving…" : profile.avatarUrl ? "Change image" : "Upload image"}
          </button>
          {profile.avatarUrl ? (
            <button type="button" className="btn sm dk pr" disabled={uploading} onClick={removeImage}>
              Remove image
            </button>
          ) : (
            <span className="mu" style={{ fontSize: 12 }}>
              Default avatar generated from your handle
            </span>
          )}
        </div>
      </div>
      <input
        ref={fileRef}
        id="avatar-upload"
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => void onImageFile(e.target.files?.[0])}
      />

      <label className="lbl" htmlFor="profile-display-name">
        Display name
      </label>
      <input
        id="profile-display-name"
        className="fld focus-ring"
        value={displayName}
        maxLength={80}
        placeholder="Your name"
        onChange={(e) => setDisplayName(e.target.value)}
      />

      <label className="lbl" htmlFor="profile-bio">
        Bio
      </label>
      <textarea
        id="profile-bio"
        className="fld focus-ring"
        value={bio}
        maxLength={500}
        rows={4}
        placeholder="Tell people what you trade, or what you watch."
        onChange={(e) => setBio(e.target.value)}
        style={{ paddingTop: 12, paddingBottom: 12, resize: "vertical" }}
      />

      <label className="lbl" htmlFor="profile-social-handle">
        Social handle or link
      </label>
      <input
        id="profile-social-handle"
        className="fld focus-ring"
        value={socialHandle}
        maxLength={120}
        placeholder="@you · https://x.com/you"
        onChange={(e) => setSocialHandle(e.target.value)}
      />

      <div className="chips" style={{ marginTop: 16 }}>
        <button type="button" className="btn pu sm pr" disabled={saving || !displayName.trim()} onClick={() => void save()}>
          {saving ? "Saving…" : "Save profile"}
        </button>
      </div>

      {err && (
        <p aria-live="polite" className="mu" style={{ color: "var(--color-rd)", fontSize: 12, marginTop: 8 }}>
          {err}
        </p>
      )}
      {saved && (
        <p aria-live="polite" className="mu" style={{ color: "var(--color-gn)", fontSize: 12, marginTop: 8 }}>
          Saved.
        </p>
      )}
    </section>
  );
}
