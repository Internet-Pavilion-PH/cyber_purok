export type GameLifecycle = {
  startAfterFrames: (start: () => (() => void) | void) => void;
  addCleanup: (cleanup: () => void) => () => void;
  dispose: () => void;
};

export const createGameLifecycle = (): GameLifecycle => {
  let disposed = false;
  let started = false;
  let firstFrame = 0;
  let secondFrame = 0;
  const cleanups = new Set<() => void>();

  const addCleanup = (cleanup: () => void) => {
    if (disposed) {
      cleanup();
      return () => {};
    }

    const wrappedCleanup = () => {
      if (!cleanups.delete(wrappedCleanup)) return;
      cleanup();
    };
    cleanups.add(wrappedCleanup);

    return wrappedCleanup;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(firstFrame);
    if (secondFrame) cancelAnimationFrame(secondFrame);

    [...cleanups].reverse().forEach((cleanup) => cleanup());
  };

  const startAfterFrames = (start: () => (() => void) | void) => {
    if (started || disposed) return;
    started = true;

    firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => {
        if (disposed) return;
        const cleanup = start();
        if (cleanup) addCleanup(cleanup);
      });
    });
  };

  return { startAfterFrames, addCleanup, dispose };
};
