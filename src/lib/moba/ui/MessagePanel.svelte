<script lang="ts">
  import messageTemplates from '../messageTemplates.json';

  type ChatMessage = { id: string; author: string; text: string };

  type Props = {
    seconds?: number;
    announcement?: string;
    chatMessages?: ChatMessage[];
  };

  let { seconds = 0, announcement = "", chatMessages = [] }: Props = $props();
  let visibleChatMessage = $state<ChatMessage | null>(null);

  $effect(() => {
    const message = chatMessages.at(-1);
    visibleChatMessage = message ?? null;
    if (!message) return;

    const timeout = setTimeout(() => {
      visibleChatMessage = null;
    }, 3500);
    return () => clearTimeout(timeout);
  });

  const activeMessage = $derived.by(() => {
    if (announcement) return { text: announcement };

    const current = messageTemplates.find((template) => {
      return seconds >= template.at && seconds < template.at + template.duration;
    });

    return current ?? null;
  });
</script>

{#if activeMessage || visibleChatMessage}
  <div class="message-panel" aria-live="polite">
    <div class="message-box">
      {#if activeMessage}
        <div>{activeMessage.text}</div>
      {/if}
      {#if visibleChatMessage}
        <div class="chat-message">{visibleChatMessage.author}: {visibleChatMessage.text}</div>
      {/if}
    </div>
  </div>
{/if}

<style>
  .message-panel {
    position: fixed;
    inset: 0;
    display: grid;
    place-items: center;
    pointer-events: none;
    z-index: 25;
  }

  .message-box {
    max-width: min(80vw, 640px);
    padding: 18px 26px;
    border-radius: 16px;
    background: rgba(96, 155, 125, 0);
    border: 1px solid rgba(111, 255, 178, 0);
    color: #ebfff1;
    font-size: clamp(0.9rem, 1.8vw, 1.6rem);
    line-height: 1.3;
    letter-spacing: 0.08em;
    text-transform: lowercase;
    text-align: center;
    backdrop-filter: blur(4px);
    animation: fadeInUp 0.5s ease-out;
  }

  .chat-message {
    overflow-wrap: anywhere;
    text-transform: none;
  }

  .chat-message:not(:first-child) {
    margin-top: 0.5rem;
  }

  @keyframes fadeInUp {
    0% {
      opacity: 0;
      transform: translateY(18px) scale(0.96);
    }
    100% {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }
</style>
