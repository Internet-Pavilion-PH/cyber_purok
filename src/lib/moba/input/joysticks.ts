export type GamepadMoveInput = { x: number; y: number };
export type GamepadAction = "a" | "q" | "w" | "e" | "r" | "1" | "5";

export interface GamepadController {
  getMoveInput: () => GamepadMoveInput;
  isConnected: () => boolean;
  dispose: () => void;
}

const GAMEPAD_DEAD_ZONE = 0.14;
const GAMEPAD_BUTTON_ACTIONS: Partial<Record<number, GamepadAction>> = {
  0: "a",
  1: "1",
  2: "q",
  3: "w",
  4: "r",
  5: "1",
  9: "5",
};

const buttonPressed = (button: GamepadButton | undefined) =>
  Boolean(button?.pressed || (button?.value ?? 0) > 0.5);

const applyDeadZone = (value: number) =>
  Math.abs(value) < GAMEPAD_DEAD_ZONE ? 0 : value;

export function createGamepadController(
  onAction?: (key: GamepadAction, isPressed: boolean) => void,
  onConnectionChange?: (connected: boolean) => void,
): GamepadController {
  let frameId = 0;
  let moveInput: GamepadMoveInput = { x: 0, y: 0 };
  let connected = false;
  const pressedButtons = new Set<number>();

  const poll = () => {
    const pads = typeof navigator !== "undefined" ? navigator.getGamepads?.() : null;
    let gamepad: Gamepad | null = null;

    if (pads) {
      for (const pad of pads) {
        if (pad?.connected) {
          gamepad = pad;
          break;
        }
      }
    }

    if (!gamepad) {
      if (connected) onConnectionChange?.(false);
      connected = false;
      moveInput = { x: 0, y: 0 };
      pressedButtons.clear();
      frameId = requestAnimationFrame(poll);
      return;
    }

    if (!connected) onConnectionChange?.(true);
    connected = true;

    // let x = applyDeadZone(gamepad.axes[0] ?? 0);
    // let y = -applyDeadZone(gamepad.axes[1] ?? 0);

    const isStandard = gamepad.mapping === "standard";
    const hatX = isStandard ? 0 : applyDeadZone(gamepad.axes[6] ?? 0);
    const hatY = isStandard ? 0 : applyDeadZone(gamepad.axes[7] ?? 0);

    let x = hatX || applyDeadZone(gamepad.axes[0] ?? 0);
    let y = -(hatY || applyDeadZone(gamepad.axes[1] ?? 0));

    if (buttonPressed(gamepad.buttons[12])) y = 1;
    if (buttonPressed(gamepad.buttons[13])) y = -1;
    if (buttonPressed(gamepad.buttons[14])) x = -1;
    if (buttonPressed(gamepad.buttons[15])) x = 1;

    const magnitude = Math.hypot(x, y);
    moveInput =
      magnitude > 1
        ? { x: x / magnitude, y: y / magnitude }
        : { x, y };

    for (let index = 0; index < gamepad.buttons.length; index += 1) {
      const isPressed = buttonPressed(gamepad.buttons[index]);
      if (isPressed && !pressedButtons.has(index)) {
        pressedButtons.add(index);
        const action = GAMEPAD_BUTTON_ACTIONS[index];
        if (action) onAction?.(action, true);
      } else if (!isPressed && pressedButtons.has(index)) {
        pressedButtons.delete(index);
        const action = GAMEPAD_BUTTON_ACTIONS[index];
        if (action) onAction?.(action, false);
      }
    }

    frameId = requestAnimationFrame(poll);
  };

  frameId = requestAnimationFrame(poll);

  return {
    getMoveInput: () => moveInput,
    isConnected: () => connected,
    dispose: () => {
      cancelAnimationFrame(frameId);
      if (connected) onConnectionChange?.(false);
      connected = false;
      moveInput = { x: 0, y: 0 };
    },
  };
}