// ─── A bot's avatar ──────────────────────────────────────────────────────────
//
// The owner's picture for the bot (BotProfile.avatar, a small square PNG main
// wrote), or, without one, the bot's initials in its stable identity colour.
// Identity colours are never state colours, so a bot can never read as an error,
// caution, or completed task. `botInitials` is also used wherever a bot's name
// is shortened to a compact mark.
//
// Decorative by default (the name is always written beside it); pass `alt`
// where the avatar stands alone.
import { IDENTITY_SPREAD, identityHueIndexes, isIdentitySlot, type BotProfile, type IdentityBot as SharedIdentityBot } from '../../../shared/bot';

type T = (key: string, vars?: Record<string, string | number>) => string;

const AVATAR_PREFIX = 'data:image/png;base64,';

/** Hangul syllables and jamo, CJK ideographs, kana: one character reads as
 *  the initial. */
const SYLLABIC_RE = /^[ᄀ-ᇿ぀-ヿ㄰-㆏㐀-䶿一-鿿가-힯豈-﫿]/u;

/** The tile's letters for a name (1–2), or for `fallback` when the name is
 *  blank. */
export function botInitials(name: string, fallback: string): string {
  const source = name.trim() || fallback.trim();
  const words = source.split(/[\s._\-/:@]+/u).filter(Boolean);
  if (words.length === 0) return '?';
  const first = Array.from(words[0])[0];
  if (SYLLABIC_RE.test(first)) return first;
  const second = words.length > 1 ? Array.from(words[1])[0] : '';
  return (first + (second && !SYLLABIC_RE.test(second) ? second : '')).toLocaleUpperCase();
}

/** Independent identity-colour palette for AIMux bot initials. */
export const BOT_IDENTITY_HUES = ['#C829D6', '#2929D6', '#2954D6', '#298ED6', '#6329D6', '#29B9D6', '#8E29D6', '#D6298D'] as const;

function idHash(botId: string): number {
  let h = 0;
  for (let i = 0; i < botId.length; i++) h = (h * 31 + botId.charCodeAt(i)) >>> 0;
  return h;
}

// The spread order and the pure assignment live in shared/bot.ts, where
// main gives each bot its slot at create (BotProfile.hue).
export { IDENTITY_SPREAD, identityHueIndexes };

type IdentityBot = SharedIdentityBot & Pick<BotProfile, 'hue'>;

// Each listed bot's colour in this window: the slot main stored with it
// (BotProfile.hue), else, for a profile without one, computed here. A bot
// keeps its colour while it exists; a removed bot's colour is free again for
// the next one added.
const assigned = new Map<string, { index: number; workspaceId: string }>();

/** Records listed bots, so their colours are told apart (useFactoryBots).
 *  `complete`: the list is every bot, so one missing from it was removed. */
export function noteBotIdentities(bots: readonly IdentityBot[], complete = false): void {
  if (complete) {
    const listed = new Set(bots.map((b) => b.id));
    for (const id of [...assigned.keys()]) if (!listed.has(id)) assigned.delete(id);
  }
  for (const b of bots) if (isIdentitySlot(b.hue)) assigned.set(b.id, { index: b.hue, workspaceId: b.workspaceId });
  const fresh = bots.filter((b) => !assigned.has(b.id));
  if (fresh.length === 0) return;
  for (const [id, index] of identityHueIndexes(fresh, [...assigned.values()])) {
    assigned.set(id, { index, workspaceId: fresh.find((b) => b.id === id)!.workspaceId });
  }
}

// A removed bot's colour, from its tombstone (main's bots.json `removed`):
// its old cards keep the colour it had.
const removedHues = new Map<string, number>();

/** Records removed bots' colour slots (useRoomSync loadRoomActors, and the
 *  Bots page as it removes one). */
export function noteRemovedBotHues(entries: Iterable<readonly [string, number]>): void {
  for (const [id, index] of entries) if (Number.isInteger(index) && index >= 0 && index < BOT_IDENTITY_HUES.length) removedHues.set(id, index);
}

function hueIndex(botId: string): number {
  return assigned.get(botId)?.index ?? removedHues.get(botId) ?? idHash(botId) % BOT_IDENTITY_HUES.length;
}

/** A bot's identity-colour slot now (kept with it when it is removed). */
export function botHueIndex(botId: string): number {
  return hueIndex(botId);
}

/** A bot's identity colour, as CSS, mixed toward the current look's text
 *  colour so it remains legible on both light and dark backgrounds. */
export function botIdentityColor(botId: string): string {
  const hue = BOT_IDENTITY_HUES[hueIndex(botId)];
  return `color-mix(in oklab, ${hue} 72%, var(--text-main))`;
}

export interface BotAvatarProps {
  bot: Pick<BotProfile, 'id' | 'name' | 'role' | 'avatar'>;
  /** Edge in px. */
  size: number;
  className?: string;
  /** The accessible name when the avatar stands alone (default: hidden). */
  alt?: string;
  /** Kept for callers that pass a translator; the mark has no words. */
  t?: T;
  /** A bot not made yet (the add form): a neutral plus mark without an
   *  assigned identity colour. */
  placeholder?: boolean;
  /** The bot is running now: show a small activity dot. */
  working?: boolean;
}

export default function BotAvatar({ bot, size, className, alt, placeholder = false, working = false }: BotAvatarProps): React.ReactElement {
  const picture = typeof bot.avatar === 'string' && bot.avatar.startsWith(AVATAR_PREFIX) ? bot.avatar : null;
  const radius = Math.max(3, Math.round(size * 0.22));
  const a11y = alt ? { role: 'img', 'aria-label': alt } : { 'aria-hidden': true as const };
  const box = { width: size, height: size, borderRadius: radius };

  if (picture !== null) {
    return (
      <span {...a11y} data-bot-avatar="image" className={`inline-block shrink-0 overflow-hidden ${className ?? ''}`} style={box}>
        <img src={picture} alt="" draggable={false} width={size} height={size} className="block w-full h-full object-cover" />
      </span>
    );
  }

  return (
    <span
      {...a11y}
      data-bot-avatar={placeholder ? 'placeholder' : 'initials'}
      data-color-slot={placeholder ? undefined : hueIndex(bot.id)}
      data-working={!placeholder && working ? 'true' : undefined}
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden font-semibold select-none ${className ?? ''}`}
      style={{
        ...box,
        backgroundColor: placeholder ? 'var(--bg-base)' : botIdentityColor(bot.id),
        color: placeholder ? 'var(--text-muted)' : 'var(--bg-base)',
        border: placeholder ? '1px solid var(--text-muted)' : undefined,
        fontSize: placeholder ? Math.max(12, Math.round(size * 0.58)) : Math.max(9, Math.round(size * 0.42)),
        fontWeight: 700,
        lineHeight: 1,
        letterSpacing: '-0.04em',
      }}
    >
      {placeholder ? '+' : botInitials(bot.name, bot.role)}
      {working && !placeholder && (
        <span
          aria-hidden="true"
          data-avatar-working-dot=""
          style={{
            position: 'absolute',
            right: 0,
            bottom: 0,
            width: Math.max(6, Math.round(size * 0.24)),
            height: Math.max(6, Math.round(size * 0.24)),
            borderRadius: '50%',
            backgroundColor: 'var(--text-main)',
            border: '1.5px solid var(--bg-base)',
          }}
        />
      )}
    </span>
  );
}
