// Motion tokens (UI-SPEC C.6). Only transform/opacity are animated; MotionConfig reducedMotion="user" turns
// transforms off for people who ask for reduced motion.
export const ease = [0.2, 0, 0, 1];
export const spring = { type: "spring", stiffness: 520, damping: 42, mass: 0.9 };
/** Sheets, dialogs and the phone viewer push. */
export const softSpring = { type: "spring", stiffness: 380, damping: 38, mass: 1 };
/** press: 100 ms */
export const snappy = { duration: 0.1, ease };

export const page = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.24, ease } },
  exit: { opacity: 0, transition: { duration: 0.12, ease: "easeIn" } },
};

export const list = {
  animate: { transition: { staggerChildren: 0.02, delayChildren: 0.02 } },
};
export const listItem = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.24, ease } },
};
