import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Plus, Trash, X } from "@phosphor-icons/react";
import { WardrobeImportFlow } from "./import-flow.jsx";
import { PLACEHOLDER_PARTS } from "../scripts/lib/placeholder-parts.mjs";
import { OptimizedImage } from "./OptimizedImage.jsx";

const TYPES = [
  { id: "all", label: "All" },
  { id: "upperbody", label: "Tops", singular: "Top" },
  { id: "wholebody_up", label: "Jackets", singular: "Jacket" },
  { id: "wholebody", label: "Dresses", singular: "Dress" },
  { id: "lowerbody", label: "Bottoms", singular: "Bottom" },
  { id: "accessories_up", label: "Accessories", singular: "Accessory" },
  { id: "shoes", label: "Shoes", singular: "Shoes" },
];

const TYPE_MAP = Object.fromEntries(TYPES.map((type) => [type.id, type]));
const FILTERS = {
  wash: { label: "In the wash", test: (item) => item.inWash },
  idle: { label: "Not worn in 60 days", test: (item) => item.idleDays >= 60 },
  placeholder: { label: "Placeholders", test: (item) => Boolean(item.placeholderImage) && item.image === item.placeholderImage },
};
const TYPE_ORDER = Object.fromEntries(TYPES.slice(1).map((type, index) => [type.id, index]));


function rgbToHex(red, green, blue) {
  return `#${[red, green, blue].map((value) => Math.max(0, Math.min(255, value)).toString(16).padStart(2, "0")).join("")}`;
}

function colorDistance(first, second) {
  return Math.sqrt(
    ((first.red - second.red) ** 2)
    + ((first.green - second.green) ** 2)
    + ((first.blue - second.blue) ** 2),
  );
}

function extractPalette(image) {
  const canvas = document.createElement("canvas");
  canvas.width = 72;
  canvas.height = 72;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const buckets = new Map();

  for (let index = 0; index < pixels.length; index += 4) {
    const alpha = pixels[index + 3];
    if (alpha < 72) continue;

    const red = pixels[index];
    const green = pixels[index + 1];
    const blue = pixels[index + 2];
    const key = `${Math.round(red / 28)}-${Math.round(green / 28)}-${Math.round(blue / 28)}`;
    const current = buckets.get(key) || { red: 0, green: 0, blue: 0, count: 0 };
    current.red += red;
    current.green += green;
    current.blue += blue;
    current.count += 1;
    buckets.set(key, current);
  }

  const ranked = [...buckets.values()]
    .map((bucket) => ({
      red: Math.round(bucket.red / bucket.count),
      green: Math.round(bucket.green / bucket.count),
      blue: Math.round(bucket.blue / bucket.count),
      count: bucket.count,
    }))
    .sort((a, b) => b.count - a.count);

  const selected = [];
  for (const color of ranked) {
    if (selected.every((existing) => colorDistance(existing, color) > 38)) selected.push(color);
    if (selected.length === 5) break;
  }

  return selected.map((color) => rgbToHex(color.red, color.green, color.blue));
}

function buildSamplingCanvas(image) {
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  canvas.getContext("2d", { willReadFrequently: true }).drawImage(image, 0, 0);
  return canvas;
}

function sampleImageColor(image, canvas, event) {
  const bounds = image.getBoundingClientRect();
  const scale = Math.min(bounds.width / image.naturalWidth, bounds.height / image.naturalHeight);
  const renderedWidth = image.naturalWidth * scale;
  const renderedHeight = image.naturalHeight * scale;
  const offsetX = (bounds.width - renderedWidth) / 2;
  const offsetY = (bounds.height - renderedHeight) / 2;
  const imageX = Math.floor((event.clientX - bounds.left - offsetX) / scale);
  const imageY = Math.floor((event.clientY - bounds.top - offsetY) / scale);

  if (imageX < 0 || imageY < 0 || imageX >= canvas.width || imageY >= canvas.height) return null;

  const context = canvas.getContext("2d", { willReadFrequently: true });
  for (let radius = 0; radius <= 18; radius += 2) {
    const startX = Math.max(0, imageX - radius);
    const startY = Math.max(0, imageY - radius);
    const width = Math.min(canvas.width - startX, (radius * 2) + 1);
    const height = Math.min(canvas.height - startY, (radius * 2) + 1);
    const data = context.getImageData(startX, startY, width, height).data;
    for (let index = 0; index < data.length; index += 4) {
      if (data[index + 3] > 96) return rgbToHex(data[index], data[index + 1], data[index + 2]);
    }
  }

  return null;
}

function GalleryItem({ item, selected, onOpen }) {
  const type = TYPE_MAP[item.part]?.singular || "wardrobe item";

  return (
    <button
      className={`gallery-item${selected ? " selected" : ""}`}
      type="button"
      onClick={() => onOpen(item.id)}
      aria-label={`View ${item.name || type}${item.inWash ? ", in the wash" : ""}`}
      aria-pressed={selected}
      data-testid={`wardrobe-item-${item.id}`}
    >
      <OptimizedImage
        src={item.thumbnail || item.image}
        alt=""
        sizes="(max-width: 520px) calc(50vw - 16px), (max-width: 860px) calc(33vw - 18px), 180px"
        breakpoints={[120, 180, 240, 320, 480]}
      />
      {item.inWash && <span className="wash-badge" aria-hidden="true">In the wash</span>}
    </button>
  );
}

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
const showDate = (value) => new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

/** Log a wear for today, with a way back from a misclick. */
function WearButton({ value, onWear, onUndo, className }) {
  const [entry, setEntry] = useState(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (action) => {
    setBusy(true); setMessage("");
    try { await action(); } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  };
  return (
    <>
      {entry && !entry.alreadyLogged
        ? <button type="button" className={className} disabled={busy} onClick={() => run(async () => { await onUndo(entry.id); setEntry(null); })}>Logged today. Undo</button>
        : <button type="button" className={className} disabled={busy || entry?.alreadyLogged} onClick={() => run(async () => setEntry(await onWear(value)))}>{entry ? "Already logged today" : "Wore this today"}</button>}
      {message && <span role="alert" className="wear-error">{message}</span>}
    </>
  );
}

/** Says when a picture is a stand-in and not the real thing, and lets the user switch. */
function PhotoSource({ item, onPhoto, onError }) {
  const standIn = item.image === item.placeholderImage;
  const change = () => onPhoto(item, standIn ? "own" : "placeholder").then(() => onError(""), (error) => onError(error.message));
  return (
    <div className="photo-source">
      <p>{standIn ? (item.ownImage ? "Showing a placeholder" : "This is a placeholder. Photograph it any time to replace it.") : "Showing your photo"}</p>
      {item.ownImage && <button type="button" className="secondary-button" onClick={change}>{standIn ? "Use my photo" : "Use placeholder"}</button>}
    </div>
  );
}

function TripCard({ trip, items, onPack, onDelete }) {
  const packed = new Set(trip.packed);
  const pieces = trip.garmentIds.map((id) => ({ key: id, item: items.find((item) => item.id === id) })).map(({ key, item }) => ({ key, label: item?.name || "Removed piece", image: item?.image, note: item?.inWash ? "In the wash" : "" }));
  const lines = [...pieces, ...trip.extras.map((extra, index) => ({ key: `extra-${index}`, label: extra }))];
  const toggle = (key) => onPack(trip.id, packed.has(key) ? trip.packed.filter((entry) => entry !== key) : [...trip.packed, key]);
  return (
    <article className="trip-card">
      <h2>{trip.name}</h2>
      <p className="trip-meta">{[trip.place, `${showDate(trip.start)} to ${showDate(trip.end)}`].filter(Boolean).join(" · ")}</p>
      {trip.weather && <p>{trip.weather}</p>}
      <div className="trip-columns">
        <fieldset>
          <legend>Pack ({lines.filter((line) => packed.has(line.key)).length} of {lines.length})</legend>
          {lines.map((line) => (
            <label key={line.key} className="pack-line">
              <input type="checkbox" checked={packed.has(line.key)} onChange={() => toggle(line.key)} />
              {line.image && <img src={line.image} alt="" loading="lazy" />}
              <span>{line.label}{line.note && <small>{line.note}</small>}</span>
            </label>
          ))}
        </fieldset>
        <div>
          <h3>Looks</h3>
          <ol className="trip-looks">
            {trip.looks.map((look, index) => (
              <li key={index}><strong>{look.name}</strong>{look.date && <span> {showDate(look.date)}</span>}<br />{look.garmentIds.map((id) => items.find((item) => item.id === id)?.name || "Removed piece").join(", ")}</li>
            ))}
          </ol>
        </div>
      </div>
      <div className="outfit-actions"><button type="button" onClick={() => onDelete(trip.id)} aria-label={`Delete trip ${trip.name}`}>Delete trip</button></div>
    </article>
  );
}

function OutfitCard({ outfit, items, onDelete, onWear, onUndo }) {
  const [board, setBoard] = useState(!outfit.image);
  const owned = outfit.garmentIds.map((id) => items.find((item) => item.id === id));
  const pieces = owned.map((item) => item?.name || "Removed piece");
  const inWash = owned.filter((item) => item?.inWash).map((item) => item.name);
  return (
    <article className="outfit-card">
      <img src={board || !outfit.image ? outfit.board : outfit.image} alt={`${outfit.name}: ${pieces.join(", ")}`} loading="lazy" />
      <div className="outfit-copy">
        <h2>{outfit.name}</h2>
        {!!outfit.occasion?.length && <p className="outfit-occasion">{outfit.occasion.join(" · ")}</p>}
        <p>{outfit.reason}</p>
        <p className="outfit-pieces">{pieces.join(", ")}</p>
        {!!inWash.length && <p className="outfit-wash">In the wash: {inWash.join(", ")}</p>}
        <div className="outfit-actions">
          {owned.every(Boolean) && <WearButton value={{ outfitId: outfit.id }} onWear={onWear} onUndo={onUndo} />}
          {outfit.image && <button type="button" onClick={() => setBoard((current) => !current)}>{board ? "Show photo" : "Show pieces"}</button>}
          <button type="button" onClick={() => onDelete(outfit.id)} aria-label={`Delete outfit ${outfit.name}`}>Delete</button>
        </div>
      </div>
    </article>
  );
}

function TagEditor({ tags, onChange }) {
  const [input, setInput] = useState("");

  const addTag = () => {
    const nextTag = input.trim().replace(/^#/, "");
    if (!nextTag || tags.some((tag) => tag.toLowerCase() === nextTag.toLowerCase())) return;
    onChange([...tags, nextTag]);
    setInput("");
  };

  return (
    <div className="tag-editor">
      <div className="editable-tags">
        {tags.map((tag) => (
          <span className="editable-tag" key={tag}>
            {tag}
            <button type="button" onClick={() => onChange(tags.filter((existing) => existing !== tag))} aria-label={`Remove ${tag}`}>
              <X size={12} weight="regular" aria-hidden="true" />
            </button>
          </span>
        ))}
      </div>
      <div className="tag-input-row">
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === ",") {
              event.preventDefault();
              addTag();
            }
          }}
          placeholder="Add a detail"
          aria-label="Add detail tag"
        />
        <button type="button" onClick={addTag} disabled={!input.trim()} aria-label="Add detail">
          <Plus size={15} weight="regular" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

function ColorControl({ label, field, value, palette, onChange, sampling, setSampling, optional = false, onClear, onAdd }) {
  if (optional && !value) {
    return (
      <div className="color-slot empty-color-slot">
        <div className="color-slot-heading">
          <span>{label}</span>
          <small>Optional</small>
        </div>
        <p>No distinct secondary color detected.</p>
        <button className="add-secondary-button" type="button" onClick={onAdd}>Add secondary color</button>
      </div>
    );
  }

  return (
    <div className="color-slot">
      <div className="color-slot-heading">
        <span>{label}</span>
        {optional && <button type="button" onClick={onClear}>Remove</button>}
      </div>
      <label className="selected-color-control">
        <input
          type="color"
          value={value || "#9a9286"}
          onChange={(event) => onChange(event.target.value)}
          aria-label={`Choose ${label.toLowerCase()}`}
        />
        <span className="selected-color-copy">
          <small>Selected</small>
          <strong>{value || "Custom"}</strong>
        </span>
      </label>
      <div className="suggestion-heading">
        <span>Image suggestions</span>
        <small>Click to apply</small>
      </div>
      <div className="palette" aria-label={`${label} suggestions from image`}>
        {palette.map((color) => (
          <button
            type="button"
            key={color}
            className={value?.toLowerCase() === color.toLowerCase() ? "active" : ""}
            style={{ backgroundColor: color }}
            onClick={() => onChange(color)}
            aria-label={`Use ${color} as ${label.toLowerCase()}`}
            title={color}
          />
        ))}
      </div>
      <button
        className={`sample-button${sampling === field ? " active" : ""}`}
        type="button"
        onClick={() => setSampling((current) => current === field ? null : field)}
      >
        {sampling === field ? "Cancel picking" : `Pick ${label.toLowerCase()} from image`}
      </button>
    </div>
  );
}

const colorKey = (colors) => Object.entries(colors || {}).sort().map((entry) => entry.join(":")).join(",");

/** One picker for each part of a placeholder drawing. Parts left alone follow the main color. */
function PlaceholderColors({ item, draft, setDraft }) {
  const names = item.part === draft.part ? PLACEHOLDER_PARTS[item.part]?.[item.placeholder.style] : null;
  if (!names) return null;
  const colors = draft.placeholderColors;
  const change = (name, color) => setDraft((current) => {
    const next = { ...current.placeholderColors };
    if (color) next[name] = color; else delete next[name];
    return { ...current, placeholderColors: next };
  });
  return (
    <fieldset className="part-colors">
      <legend>Placeholder parts</legend>
      <div>
        {names.map((name) => (
          <div className="part-color" key={name}>
            <label>
              <input type="color" value={colors[name] || draft.color || "#9a9286"} data-auto={!colors[name]} onChange={(event) => change(name, event.target.value)} />
              <span>{name[0].toUpperCase() + name.slice(1)}</span>
            </label>
            {colors[name] ? <button type="button" onClick={() => change(name, null)} aria-label={`Reset ${name} color`}>Reset</button> : <small>Auto</small>}
          </div>
        ))}
      </div>
      <p>Save to redraw the placeholder.</p>
    </fieldset>
  );
}

function ItemEditor({ item, draft, setDraft, palette, sampling, setSampling, sampleStatus }) {
  const suggestedSecondary = palette.find((color) => color.toLowerCase() !== draft.color?.toLowerCase()) || "#9a9286";

  return (
    <div className="item-editor">
      <label className="field">
        <span>Name</span>
        <input
          value={draft.name}
          onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
          placeholder={TYPE_MAP[draft.part]?.singular || "Wardrobe item"}
        />
      </label>

      <label className="field">
        <span>Category</span>
        <select value={draft.part} onChange={(event) => setDraft((current) => ({ ...current, part: event.target.value }))}>
          {TYPES.slice(1).map((type) => <option value={type.id} key={type.id}>{type.label}</option>)}
        </select>
      </label>

      <label className="field">
        <span>Price paid (optional)</span>
        <input type="number" min="0" step="0.01" inputMode="decimal" value={draft.price} onChange={(event) => setDraft((current) => ({ ...current, price: event.target.value }))} />
      </label>

      <fieldset className="color-field">
        <legend>Colors</legend>
        <div className="colors-editor">
          <ColorControl
            label="Primary color"
            field="primary"
            value={draft.color}
            palette={palette}
            onChange={(color) => setDraft((current) => ({ ...current, color }))}
            sampling={sampling}
            setSampling={setSampling}
          />
          <ColorControl
            label="Secondary color"
            field="secondary"
            value={draft.secondaryColor}
            palette={palette}
            onChange={(secondaryColor) => setDraft((current) => ({ ...current, secondaryColor }))}
            sampling={sampling}
            setSampling={setSampling}
            optional
            onClear={() => setDraft((current) => ({ ...current, secondaryColor: null }))}
            onAdd={() => setDraft((current) => ({ ...current, secondaryColor: suggestedSecondary }))}
          />
        </div>
        <p className="color-help" aria-live="polite">{sampling ? `Click anywhere on the garment to sample the ${sampling} color.` : sampleStatus || "Primary colors come from the image. A secondary is suggested only when a distinct color has meaningful coverage."}</p>
      </fieldset>

      {item.placeholder && item.image === item.placeholderImage && <PlaceholderColors item={item} draft={draft} setDraft={setDraft} />}

      <div className="field details-field">
        <span>Details</span>
        <TagEditor tags={draft.tags} onChange={(tags) => setDraft((current) => ({ ...current, tags }))} />
      </div>
    </div>
  );
}

function ItemViewer({ item, onClose, onSave, onDelete, onWear, onUndo, onWash, onPhoto }) {
  const [washError, setWashError] = useState("");
  const closeButtonRef = useRef(null);
  const imageRef = useRef(null);
  const samplingCanvasRef = useRef(null);
  const shakeTimerRef = useRef(null);
  const [sampling, setSampling] = useState(null);
  const [sampleStatus, setSampleStatus] = useState("");
  const [palette, setPalette] = useState(item.palette || []);
  const [draft, setDraft] = useState({ name: item.name || "", part: item.part, color: item.color || "#9a9286", secondaryColor: item.secondaryColor || null, tags: [...(item.tags || [])], price: item.price ?? "", placeholderColors: { ...item.placeholder?.colors } });
  const [shaking, setShaking] = useState(false);
  const [closeBlocked, setCloseBlocked] = useState(false);
  const type = TYPE_MAP[item.part]?.singular || "Wardrobe item";
  const hasModeledImage = Boolean(item.modeledImage);
  const pieceRotation = useMemo(() => {
    const hash = [...item.id].reduce((total, character) => total + character.charCodeAt(0), 0);
    return `${(hash % 9) - 4}deg`;
  }, [item.id]);

  const isDirty = useMemo(() => {
    const normalizedTags = (tags) => tags.map((tag) => tag.trim()).filter(Boolean);
    return JSON.stringify({
      name: draft.name.trim(),
      part: draft.part,
      color: draft.color?.toLowerCase() || null,
      secondaryColor: draft.secondaryColor?.toLowerCase() || null,
      tags: normalizedTags(draft.tags),
      price: String(draft.price ?? ""),
      placeholderColors: colorKey(draft.placeholderColors),
    }) !== JSON.stringify({
      name: (item.name || "").trim(),
      part: item.part,
      color: item.color?.toLowerCase() || null,
      secondaryColor: item.secondaryColor?.toLowerCase() || null,
      tags: normalizedTags(item.tags || []),
      price: String(item.price ?? ""),
      placeholderColors: colorKey(item.placeholder?.colors),
    });
  }, [draft, item]);

  const nudgeUnsaved = useCallback(() => {
    setCloseBlocked(true);
    setShaking(false);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => setShaking(true));
    });
    clearTimeout(shakeTimerRef.current);
    shakeTimerRef.current = setTimeout(() => setShaking(false), 420);
  }, []);

  const requestClose = useCallback(() => {
    if (isDirty) nudgeUnsaved();
    else onClose();
  }, [isDirty, nudgeUnsaved, onClose]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        if (sampling) setSampling(null);
        else requestClose();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    document.body.classList.add("viewer-open");
    closeButtonRef.current?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.classList.remove("viewer-open");
      clearTimeout(shakeTimerRef.current);
    };
  }, [requestClose, sampling]);

  useEffect(() => {
    if (!isDirty) setCloseBlocked(false);
  }, [isDirty]);

  useEffect(() => {
    setSampling(null);
    setPalette(item.palette || []);
    setDraft({ name: item.name || "", part: item.part, color: item.color || "#9a9286", secondaryColor: item.secondaryColor || null, tags: [...(item.tags || [])], price: item.price ?? "", placeholderColors: { ...item.placeholder?.colors } });
    // Only a different piece or a save resets the form, not a wear or wash update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, item.name, item.part, item.color, item.secondaryColor, item.price, colorKey(item.placeholder?.colors), (item.tags || []).join("|")]);

  const cancelEditing = () => {
    setDraft({ name: item.name || "", part: item.part, color: item.color || "#9a9286", secondaryColor: item.secondaryColor || null, tags: [...(item.tags || [])], price: item.price ?? "", placeholderColors: { ...item.placeholder?.colors } });
    setSampling(null);
    setSampleStatus("");
    onClose();
  };

  const saveEditing = async () => {
    setSampling(null);
    try {
      await onSave({ ...item, ...draft, name: draft.name.trim(), tags: draft.tags.map((tag) => tag.trim()).filter(Boolean) });
      setSampleStatus("Changes saved.");
    } catch (saveError) { setSampleStatus(saveError.message); }
  };

  const handleImageLoad = (event) => {
    samplingCanvasRef.current = buildSamplingCanvas(event.currentTarget);
    const extracted = extractPalette(event.currentTarget);
    setPalette([...new Set([...(item.palette || []), ...extracted])].slice(0, 5));
  };

  const handleImageClick = (event) => {
    if (!sampling || !samplingCanvasRef.current) return;
    const color = sampleImageColor(event.currentTarget, samplingCanvasRef.current, event);
    if (!color) {
      setSampleStatus("That spot is transparent—try directly on the garment.");
      return;
    }
    const targetField = sampling === "secondary" ? "secondaryColor" : "color";
    setDraft((current) => ({ ...current, [targetField]: color }));
    setPalette((current) => [color, ...current.filter((existing) => existing.toLowerCase() !== color.toLowerCase())].slice(0, 5));
    setSampleStatus(`Sampled ${color} as the ${sampling} color.`);
    setSampling(null);
  };

  const garmentArtwork = (
    <div
      className={`viewer-art${hasModeledImage ? " viewer-art-floating" : ""}${sampling ? " sampling" : ""}`}
      style={hasModeledImage ? { "--piece-rotation": pieceRotation } : undefined}
    >
      <OptimizedImage
        ref={imageRef}
        src={item.image}
        alt={`Selected ${type.toLowerCase()}`}
        sizes="(max-width: 520px) 40vw, 300px"
        breakpoints={[160, 240, 320, 480, 640]}
        priority
        onLoad={handleImageLoad}
        onClick={handleImageClick}
      />
      {sampling && <span className="sample-hint">Click garment to sample</span>}
    </div>
  );

  return (
    <div className="viewer-overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && requestClose()}>
    <div className="viewer-entry">
    <aside className={`viewer editing${hasModeledImage ? " has-modeled-image" : ""}${shaking ? " shake" : ""}`} role="dialog" aria-modal="true" aria-label="Selected wardrobe item">
      <button className="viewer-icon-close" type="button" onClick={requestClose} aria-label="Close viewer" ref={closeButtonRef}>
        <X size={24} weight="light" aria-hidden="true" />
      </button>

      {hasModeledImage ? (
        <div className="modeled-hero">
          <OptimizedImage
            className="modeled-hero-photo"
            src={item.modeledImage}
            alt={`${draft.name || type} worn by a model`}
            sizes="(max-width: 860px) 100vw, 520px"
            breakpoints={[320, 480, 640, 800, 1040, 1280]}
            quality={82}
            priority
          />
          <div className="viewer-heading modeled-heading">
            <div>
              <h2>{draft.name || TYPE_MAP[draft.part]?.singular}</h2>
            </div>
          </div>
          {garmentArtwork}
        </div>
      ) : (
        <>
          <div className="viewer-heading">
            <div>
              <h2>{draft.name || TYPE_MAP[draft.part]?.singular}</h2>
            </div>
          </div>
          {garmentArtwork}
        </>
      )}

      <div className="viewer-details editing">
        <section className="wear-panel" aria-label="Wear and laundry">
          <p>{item.wears ? `Worn ${plural(item.wears, "time")}, last on ${showDate(item.lastWorn)}` : "No wears logged yet"}{item.costPerWear != null && ` · $${item.costPerWear.toFixed(2)} per wear`}</p>
          <div>
            <WearButton key={item.id} className="secondary-button" value={{ garmentIds: [item.id] }} onWear={onWear} onUndo={onUndo} />
            <button type="button" className="secondary-button" aria-pressed={item.inWash} onClick={() => onWash(item, !item.inWash).then(() => setWashError(""), (error) => setWashError(error.message))}>{item.inWash ? "Mark as clean" : "Put in the wash"}</button>
          </div>
          {item.placeholderImage && <PhotoSource item={item} onPhoto={onPhoto} onError={setWashError} />}
          {washError && <p role="alert" className="wear-error">{washError}</p>}
        </section>
        <ItemEditor
          item={item}
          draft={draft}
          setDraft={setDraft}
          palette={palette}
          sampling={sampling}
          setSampling={setSampling}
          sampleStatus={sampleStatus}
        />

        {closeBlocked && <p className="unsaved-notice" role="status">Save or cancel changes before closing.</p>}

        <div className="viewer-actions">
          <button className="delete-button" type="button" onClick={() => onDelete(item.id)}>
            <Trash size={15} weight="regular" aria-hidden="true" /> Delete
          </button>
          <span className="action-spacer" />
          <button className="secondary-button" type="button" onClick={cancelEditing}>Cancel</button>
          <button className="primary-button" type="button" onClick={saveEditing}>
            <Check size={15} weight="bold" aria-hidden="true" /> Save
          </button>
        </div>
      </div>
    </aside>
    </div>
    </div>
  );
}

export function App() {
  const [items, setItems] = useState([]);
  const [activeType, setActiveType] = useState("all");
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [outfits, setOutfits] = useState([]);
  const [trips, setTrips] = useState([]);
  const [filter, setFilter] = useState(null);
  const showOutfits = activeType === "outfits";
  const showTrips = activeType === "trips";
  const showPieces = !showOutfits && !showTrips;

  const loadTrips = useCallback(() => {
    fetch("/api/import/trips", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : []))
      .then(setTrips)
      .catch(() => {});
  }, []);

  const loadOutfits = useCallback(() => {
    fetch("/api/import/outfits", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : []))
      .then(setOutfits)
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadOutfits();
    loadTrips();
    fetch("/api/import/wardrobe", { cache: "no-store" })
      .then((response) => {
        if (!response.ok) throw new Error("Could not load the wardrobe.");
        return response.json();
      })
      .then((loadedItems) => {
        setItems(loadedItems);
      })
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false));
  }, [loadOutfits, loadTrips]);

  const selectedItem = items.find((item) => item.id === selectedId) || null;

  const visibleItems = useMemo(() => {
    const matches = FILTERS[filter]?.test || (() => true);
    const filtered = items.filter((item) => (activeType === "all" || item.part === activeType) && matches(item));
    return [...filtered].sort((a, b) => {
      if (activeType === "all") {
        const typeDifference = (TYPE_ORDER[a.part] ?? 99) - (TYPE_ORDER[b.part] ?? 99);
        if (typeDifference) return typeDifference;
      }
      return a.id.localeCompare(b.id);
    });
  }, [activeType, filter, items]);

  const chooseType = (typeId) => {
    setActiveType(typeId);
    setSelectedId(null);
    if (typeId === "outfits") loadOutfits();
    if (typeId === "trips") loadTrips();
  };

  const saveItem = async (updatedItem) => {
    const { name, part, color, secondaryColor, tags, price, placeholderColors } = updatedItem;
    const response = await fetch(`/api/import/wardrobe/${updatedItem.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, part, color, secondaryColor, tags, price, placeholderColors }) });
    const value = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(value.error || "Could not save the changes.");
    setItems((current) => current.map((item) => item.id === value.id ? value : item));
  };

  const deleteOutfit = async (id) => {
    const response = await fetch(`/api/import/outfits/${id}`, { method: "DELETE" }).catch(() => null);
    if (!response?.ok && response?.status !== 404) { setError("Could not delete the outfit."); return; }
    setOutfits((current) => current.filter((outfit) => outfit.id !== id));
  };

  const deleteItem = async (id) => {
    if (id.startsWith("import-")) {
      try {
        const response = await fetch(`/api/import/wardrobe/${id}`, { method: "DELETE" });
        if (!response.ok && response.status !== 404) throw new Error("Could not delete the imported item.");
      } catch (requestError) {
        setError(requestError.message);
        return;
      }
    }
    setItems((current) => current.filter((item) => item.id !== id));
    setSelectedId(null);
  };

  const addImportedItem = useCallback((newItem) => {
    setItems((current) => current.some((item) => item.id === newItem.id) ? current : [...current, newItem]);
  }, []);

  const request = async (url, method, value) => {
    const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: value && JSON.stringify(value) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "That change could not be saved.");
    return result;
  };

  const logWear = async (value) => {
    const result = await request("/api/import/wears", "POST", value);
    setItems(result.items);
    return result.entry;
  };

  const undoWear = async (id) => setItems((await request(`/api/import/wears/${id}`, "DELETE")).items);

  const setInWash = async (item, inWash) => {
    const value = await request(`/api/import/wardrobe/${item.id}`, "PATCH", { inWash });
    setItems((current) => current.map((entry) => entry.id === value.id ? value : entry));
  };

  const choosePhoto = async (item, use) => {
    const value = await request(`/api/import/wardrobe/${item.id}/photo`, "POST", { use });
    setItems((current) => current.map((entry) => entry.id === value.id ? value : entry));
  };

  const cleanAll = async () => {
    try { setItems((await request("/api/import/clean", "POST")).items); setFilter(null); }
    catch (requestError) { setError(requestError.message); }
  };

  const packTrip = async (id, packed) => {
    setTrips((current) => current.map((trip) => trip.id === id ? { ...trip, packed } : trip));
    try { await request(`/api/import/trips/${id}`, "PATCH", { packed }); }
    catch (requestError) { setError(requestError.message); loadTrips(); }
  };

  const deleteTrip = async (id) => {
    try { await request(`/api/import/trips/${id}`, "DELETE"); setTrips((current) => current.filter((trip) => trip.id !== id)); }
    catch (requestError) { setError(requestError.message); }
  };

  return (
    <div className={`app-shell${selectedItem ? " has-selection" : ""}`}>
      <main className="gallery-pane">
        <header className="gallery-header">
          <div className="gallery-meta-row">
            <p className="piece-count">{showOutfits ? `${outfits.length} ${outfits.length === 1 ? "outfit" : "outfits"}` : showTrips ? `${trips.length} ${trips.length === 1 ? "trip" : "trips"}` : `${items.length} ${items.length === 1 ? "piece" : "pieces"}`}</p>
          </div>
          <nav className="category-nav" aria-label="Filter wardrobe by item type">
            {TYPES.map((type) => (
              <button
                key={type.id}
                type="button"
                className={activeType === type.id ? "active" : ""}
                onClick={() => chooseType(type.id)}
                aria-pressed={activeType === type.id}
              >
                {type.label}
              </button>
            ))}
            <button type="button" className={showOutfits ? "active" : ""} onClick={() => chooseType("outfits")} aria-pressed={showOutfits}>Outfits</button>
            <button type="button" className={showTrips ? "active" : ""} onClick={() => chooseType("trips")} aria-pressed={showTrips}>Trips</button>
          </nav>
          {showPieces && !!items.length && (
            <div className="status-filters" role="group" aria-label="Filter by status">
              {Object.entries(FILTERS).map(([id, { label, test }]) => (
                <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter((current) => current === id ? null : id)}>
                  {label} <span>{items.filter(test).length}</span>
                </button>
              ))}
              {filter === "wash" && items.some((item) => item.inWash) && <button type="button" className="text-action" onClick={cleanAll}>Mark all clean</button>}
            </div>
          )}
        </header>

        {error && <p className="status error">{error}</p>}
        {!error && loading && <p className="status">Loading wardrobe</p>}
        {!error && !loading && showPieces && !items.length && <p className="status empty">Drop, paste, or add photos of your clothes to get started.</p>}

        {showOutfits && !outfits.length && <p className="status empty">No outfits yet. Ask Claude to make some from your wardrobe.</p>}
        {showOutfits && !!outfits.length && (
          <section className="outfit-grid" aria-label="Outfits">
            {outfits.map((outfit) => <OutfitCard key={outfit.id} outfit={outfit} items={items} onDelete={deleteOutfit} onWear={logWear} onUndo={undoWear} />)}
          </section>
        )}

        {showTrips && !trips.length && <p className="status empty">No trips yet. Tell Claude where you’re going and when.</p>}
        {showTrips && !!trips.length && (
          <section className="trip-list" aria-label="Trips">
            {trips.map((trip) => <TripCard key={trip.id} trip={trip} items={items} onPack={packTrip} onDelete={deleteTrip} />)}
          </section>
        )}

        {showPieces && !!items.length && !visibleItems.length && <p className="status empty">Nothing here right now.</p>}
        {showPieces && !!visibleItems.length && (
          <section className="gallery-grid" aria-label={`${TYPE_MAP[activeType]?.label || "All"} wardrobe items`}>
            {visibleItems.map((item) => (
              <GalleryItem
                key={item.id}
                item={item}
                selected={selectedId === item.id}
                onOpen={setSelectedId}
              />
            ))}
          </section>
        )}
      </main>

      {selectedItem && <ItemViewer item={selectedItem} onClose={() => setSelectedId(null)} onSave={saveItem} onDelete={deleteItem} onWear={logWear} onUndo={undoWear} onWash={setInWash} onPhoto={choosePhoto} />}
      <WardrobeImportFlow onGarmentApproved={addImportedItem} />
    </div>
  );
}
