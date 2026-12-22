const ACTIONS = Object.freeze({
  NONE: "none",
  START: "start",
  CANCEL: "cancel",
  KICK: "kick",
});

const DEFAULT_GRACE_SECONDS = 60;
const MIN_GRACE_SECONDS = 30;
const MAX_GRACE_SECONDS = 600;

function clampGrace(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_GRACE_SECONDS;
  return Math.min(MAX_GRACE_SECONDS, Math.max(MIN_GRACE_SECONDS, Math.round(parsed)));
}

function decide({ pending = null, inRoom = false, cameraOn = false, now = Date.now() }) {
  if (!inRoom || cameraOn) return pending ? ACTIONS.CANCEL : ACTIONS.NONE;
  if (!pending) return ACTIONS.START;
  return now >= toMillis(pending.deadlineAt) ? ACTIONS.KICK : ACTIONS.NONE;
}

function deadlineFrom(now, graceSeconds) {
  return new Date(now + clampGrace(graceSeconds) * 1000);
}

function remainingMs(deadlineAt, now) {
  return Math.max(0, toMillis(deadlineAt) - now);
}

function toMillis(value) {
  if (value instanceof Date) return value.getTime();
  const parsed = new Date(value ?? 0).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

module.exports = {
  ACTIONS,
  DEFAULT_GRACE_SECONDS,
  MAX_GRACE_SECONDS,
  MIN_GRACE_SECONDS,
  clampGrace,
  deadlineFrom,
  decide,
  remainingMs,
};
