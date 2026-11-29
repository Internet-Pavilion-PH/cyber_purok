<script lang="ts">
  import { heroState, maxHp, maxMana } from "./entities/heroStore";
  import GameClock from "./ui/GameClock.svelte";
  import MinimapPanel from "./ui/MinimapPanel.svelte";
  import ChatPanel from "./ui/ChatPanel.svelte";
  import PlayerListPanel from "./ui/PlayerListPanel.svelte";
  import DisconnectOverlay from "./ui/DisconnectOverlay.svelte";
  import MessagePanel from "./ui/MessagePanel.svelte";

  type DebugPoint = { x: number; y: number };

  let {
    heroPosition = null,
    remoteMarkers = [],
    onlinePlayers = [],
    chatMessages = [],
    debugPoint = { x: 0, y: 0 },
    fps = 0,
    serverConnected = false,
    serverConnectionState = "preparing",
    playerName = "Player Hero",
    announcement = "",
    onMoveInput,
    onMinimapSelect,
    onReconnect,
    onChatSend,
  }: {
    heroPosition?: { x: number; z: number; yaw?: number } | null;
    remoteMarkers?: { id: string; name: string; x: number; z: number; color: string; yaw?: number; pulse?: boolean }[];
    onlinePlayers?: Array<{ id: string; name: string; guavaCount?: number }>;
    chatMessages?: Array<{ id: string; author: string; text: string }>;
    debugPoint?: DebugPoint;
    fps?: number;
    serverConnected?: boolean;
    serverConnectionState?: "preparing" | "connecting" | "connected" | "disconnected";
    playerName?: string;
    announcement?: string;
    onMoveInput?: (input: { x: number; y: number }) => void;
    onMinimapSelect?: (point: { x: number; z: number }) => void;
    onReconnect?: () => void;
    onChatSend?: (text: string) => void;
  } = $props();

  const mapSize = 1000;
  const isMobile =
    typeof window !== "undefined" &&
    ((typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(navigator.userAgent)) ||
      (typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches));

  let gameSeconds = $state(0);
  let joystickBase: HTMLDivElement | null = $state(null);
  let joystickPointerId: number | null = $state(null);
  let joystickKnobX = $state(0);
  let joystickKnobY = $state(0);

  const joystickRadius = 32;

  const updateJoystick = (event: PointerEvent) => {
    if (!joystickBase || event.pointerId !== joystickPointerId) return;

    const rect = joystickBase.getBoundingClientRect();
    const dx = event.clientX - (rect.left + rect.width / 2);
    const dy = event.clientY - (rect.top + rect.height / 2);
    const distance = Math.hypot(dx, dy);
    const scale = distance > joystickRadius ? joystickRadius / distance : 1;
    const x = dx * scale;
    const y = dy * scale;

    joystickKnobX = x;
    joystickKnobY = y;
    onMoveInput?.({ x: x / joystickRadius, y: -y / joystickRadius });
  };

  const startJoystick = (event: PointerEvent) => {
    if (!joystickBase) return;

    joystickPointerId = event.pointerId;
    joystickBase.setPointerCapture?.(event.pointerId);
    updateJoystick(event);
  };

  const stopJoystick = (event: PointerEvent) => {
    if (event.pointerId !== joystickPointerId) return;

    joystickPointerId = null;
    joystickKnobX = 0;
    joystickKnobY = 0;
    onMoveInput?.({ x: 0, y: 0 });
  };

  $effect(() => {
    const intervalId = window.setInterval(() => {
      gameSeconds += 1;
    }, 1000);

    return () => window.clearInterval(intervalId);
  });
</script>

<div class="moba-ui" aria-label="MOBA heads-up display">
  <GameClock seconds={gameSeconds} />
  <MessagePanel seconds={gameSeconds} announcement={announcement} />

  <div class="minimap-group">
    <MinimapPanel
      heroPosition={heroPosition}
      remoteMarkers={remoteMarkers}
      debugPoint={debugPoint}
      fps={fps}
      mapSize={mapSize}
      isMobile={isMobile}
      onMinimapSelect={onMinimapSelect}
    />

    <div class="chat-stack">
      <ChatPanel chatMessages={chatMessages} onChatSend={onChatSend} />
    </div>
  </div>

  <DisconnectOverlay connectionState={serverConnectionState} onReconnect={onReconnect} />
  <PlayerListPanel
    onlinePlayers={onlinePlayers}
    serverConnected={serverConnected}
    connectionState={serverConnectionState}
    onReconnect={onReconnect}
  />

  {#if isMobile}
    <div
      bind:this={joystickBase}
      class="joystick"
      role="application"
      aria-label="Movement joystick"
      onpointerdown={startJoystick}
      onpointermove={updateJoystick}
      onpointerup={stopJoystick}
      onpointercancel={stopJoystick}
    >
      <div
        class="joystick-knob"
        style={`transform: translate(${joystickKnobX}px, ${joystickKnobY}px)`}
      ></div>
    </div>
  {/if}
</div>

<style>
  .moba-ui {
    position: fixed;
    inset: 0;
    z-index: 20;
    pointer-events: none;
  }

  .minimap-group {
    position: absolute;
    top: 16px;
    left: 16px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    z-index: 2;
  }

  .chat-stack {
    position: relative;
    z-index: 1;
    margin-top: 6px;
    pointer-events: auto;
    align-self: flex-start;
  }

  .joystick {
    position: absolute;
    left: 24px;
    bottom: 24px;
    width: 112px;
    height: 112px;
    border: 1px solid rgba(255, 255, 255, 0.38);
    border-radius: 50%;
    background: rgba(0, 0, 0, 0.22);
    box-shadow: inset 0 0 24px rgba(255, 255, 255, 0.08);
    pointer-events: auto;
    touch-action: none;
    user-select: none;
    z-index: 4;
  }

  .joystick-knob {
    position: absolute;
    left: 32px;
    top: 32px;
    width: 48px;
    height: 48px;
    border: 1px solid rgba(255, 255, 255, 0.72);
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.24);
    box-shadow: 0 4px 18px rgba(0, 0, 0, 0.28);
    will-change: transform;
  }

  @media (max-width: 640px) {
    .minimap-group {
      top: 10px;
      left: 10px;
    }

    .joystick {
      left: 18px;
      bottom: 18px;
    }
  }
</style>
