import { createAudioPlayer, AudioPlayer, setAudioModeAsync } from 'expo-audio';
import { Asset } from 'expo-asset';

export interface CelebrationEvent {
    id: number;
    allTodayCompleted: boolean;
}

type CelebrationListener = (event: CelebrationEvent) => void;

const listeners = new Set<CelebrationListener>();
let nextEventId = 1;

const CHIME_SOUND = require('../../assets/sounds/completion_chime.wav');
const FINALE_SOUND = require('../../assets/sounds/completion_finale.wav');

let activePlayer: AudioPlayer | null = null;

export function subscribeCelebration(listener: CelebrationListener): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export async function playCompletionSound(isGrandFinale = false): Promise<void> {
    try {
        await setAudioModeAsync({
            playsInSilentMode: false,
            interruptionMode: 'mixWithOthers',
        });

        if (activePlayer) {
            try {
                activePlayer.pause();
                activePlayer.remove();
            } catch {
                // Ignore cleanup error
            }
            activePlayer = null;
        }

        const source = isGrandFinale ? FINALE_SOUND : CHIME_SOUND;
        const [asset] = await Asset.loadAsync(source);
        const playUri = asset?.localUri || asset?.uri;

        const player = createAudioPlayer(playUri ? { uri: playUri } : source);
        activePlayer = player;
        player.volume = 0.85;
        player.play();

        (player as any).addListener?.('playbackStatusUpdate', (status: any) => {
            if (status.didJustFinish || status.error) {
                if (activePlayer === player) {
                    activePlayer = null;
                }
                try {
                    player.remove();
                } catch {
                    // Ignore cleanup error
                }
            }
        });
    } catch {
        // Ignore audio errors if blocked or unavailable
    }
}

export function triggerReminderCompletionCelebration(options?: {
    allTodayCompleted?: boolean;
}): void {
    const allTodayCompleted = Boolean(options?.allTodayCompleted);
    playCompletionSound(allTodayCompleted);

    const event: CelebrationEvent = {
        id: nextEventId++,
        allTodayCompleted,
    };

    listeners.forEach((listener) => {
        try {
            listener(event);
        } catch {
            // Ignore listener errors
        }
    });
}
