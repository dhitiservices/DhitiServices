// Motion tokens (DESIGN-V7 2.9; the same values exist as CSS variables --ease-* / --dur-* in index.css). Only
// transform and opacity are animated; MotionConfig reducedMotion="user" turns transforms off for people who ask for
// reduced motion. Every UI transition is at most 420 ms; a number settles in 480 ms.
export const ease = [0.2, 0, 0, 1];
export const easeDecel = [0.05, 0.7, 0.1, 1];
export const easeAccel = [0.3, 0, 0.8, 0.15];
export const easeSpring = [0.32, 0.72, 0, 1];
export const dur = { press: 0.1, quick: 0.16, standard: 0.24, emphasis: 0.32, hero: 0.42, settle: 0.48 };

/** Snappy: nav pill, segmented, switch. */
export const spring = { type: "spring", stiffness: 520, damping: 42, mass: 0.9 };
/** Sheets, dialogs and the phone viewer push. */
export const softSpring = { type: "spring", stiffness: 380, damping: 38, mass: 1 };
/** Hero, toasts. */
export const gentleSpring = { type: "spring", stiffness: 240, damping: 30, mass: 1 };
/** press: 100 ms */
export const snappy = { duration: dur.press, ease };

export const page = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0, transition: { duration: dur.standard, ease: easeDecel } },
  exit: { opacity: 0, transition: { duration: 0.12, ease: easeAccel } },
};

/** 30 ms per child (DESIGN-V7 2.9). */
export const list = {
  animate: { transition: { staggerChildren: 0.03, delayChildren: 0.02 } },
};
export const listItem = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0, transition: { duration: dur.standard, ease: easeDecel } },
};
