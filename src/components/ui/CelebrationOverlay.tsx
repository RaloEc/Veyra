import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
    Easing,
    useAnimatedStyle,
    useSharedValue,
    withTiming,
    type SharedValue,
} from 'react-native-reanimated';
import Svg, { Polygon } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { subscribeCelebration } from '../../services/celebrationService';
import { useVeyraTheme } from '../../theme/useVeyraTheme';

const FALLBACK_COLORS = ['#3ab0b0', '#5ce1e6', '#2b8f8f'];
const CELEBRATION_EMOJIS = ['✨', '✅', '⭐', '🎉'] as const;

type ParticleShape = 'circle' | 'square' | 'star' | 'emoji';

interface ParticleSpec {
    id: string;
    shape: ParticleShape;
    color: string;
    emoji?: string;
    angle: number;
    maxRadius: number;
    gravityDrop: number;
    spinDeg: number;
    size: number;
}

interface BurstSpec {
    id: string;
    originX: number;
    originY: number;
    durationMs: number;
    particles: ParticleSpec[];
}

function randomInRange(min: number, max: number): number {
    return Math.random() * (max - min) + min;
}

function pickRandom<T>(items: readonly T[]): T {
    return items[Math.floor(Math.random() * items.length)];
}

function createBurstParticles(
    burstId: string,
    particleCount: number,
    colors: string[]
): ParticleSpec[] {
    const shapes: ParticleShape[] = ['circle', 'square', 'star', 'emoji'];
    const particles: ParticleSpec[] = [];

    for (let i = 0; i < particleCount; i++) {
        const shape = pickRandom(shapes);
        const scalar = randomInRange(0.95, 1.15);
        particles.push({
            id: `${burstId}-p-${i}`,
            shape,
            color: pickRandom(colors),
            emoji: shape === 'emoji' ? pickRandom(CELEBRATION_EMOJIS) : undefined,
            angle: randomInRange(0, Math.PI * 2),
            maxRadius: randomInRange(65, 185),
            gravityDrop: randomInRange(130, 210),
            spinDeg: randomInRange(-360, 360),
            size: Math.round((shape === 'emoji' ? 16 : 9) * scalar),
        });
    }

    return particles;
}

const ConfettiParticle = React.memo(function ConfettiParticle({
    particle,
    originX,
    originY,
    progress,
}: {
    particle: ParticleSpec;
    originX: number;
    originY: number;
    progress: SharedValue<number>;
}) {
    const animatedStyle = useAnimatedStyle(() => {
        const p = progress.value;
        // Fast radial burst with exponential-like deceleration (matches canvas-confetti decay)
        const radialFactor = 1 - Math.pow(1 - p, 2.6);
        const tx = Math.cos(particle.angle) * particle.maxRadius * radialFactor;
        const ty =
            Math.sin(particle.angle) * particle.maxRadius * radialFactor +
            particle.gravityDrop * p * p;

        const opacity = p < 0.7 ? 1 : Math.max(0, 1 - (p - 0.7) / 0.3);
        const scale = p < 0.12 ? 0.5 + (p / 0.12) * 0.5 : 1;

        return {
            opacity,
            transform: [
                { translateX: originX + tx - particle.size / 2 },
                { translateY: originY + ty - particle.size / 2 },
                { rotate: `${particle.spinDeg * p}deg` },
                { scale },
            ],
        };
    });

    return (
        <Animated.View style={[styles.particle, animatedStyle]}>
            {particle.shape === 'emoji' ? (
                <Text style={{ fontSize: particle.size, lineHeight: particle.size + 4 }}>
                    {particle.emoji}
                </Text>
            ) : particle.shape === 'star' ? (
                <Svg width={particle.size + 2} height={particle.size + 2} viewBox="0 0 24 24">
                    <Polygon
                        points="12,2 15.09,8.26 22,9.27 17,14.14 18.18,21.02 12,17.77 5.82,21.02 7,14.14 2,9.27 8.91,8.26"
                        fill={particle.color}
                    />
                </Svg>
            ) : (
                <View
                    style={{
                        width: particle.size,
                        height: particle.size,
                        backgroundColor: particle.color,
                        borderRadius: particle.shape === 'circle' ? particle.size / 2 : 2,
                    }}
                />
            )}
        </Animated.View>
    );
});

function FireworkBurst({ burst }: { burst: BurstSpec }) {
    const progress = useSharedValue(0);

    useEffect(() => {
        progress.value = withTiming(1, {
            duration: burst.durationMs,
            easing: Easing.linear,
        });
    }, [burst.durationMs, progress]);

    return (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
            {burst.particles.map((particle) => (
                <ConfettiParticle
                    key={particle.id}
                    particle={particle}
                    originX={burst.originX}
                    originY={burst.originY}
                    progress={progress}
                />
            ))}
        </View>
    );
}

export function CelebrationOverlay() {
    const { width, height } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const { accent, colors, isDark } = useVeyraTheme();

    const [bursts, setBursts] = useState<BurstSpec[]>([]);
    const [showGrandFinaleBanner, setShowGrandFinaleBanner] = useState(false);

    const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
    const intervalsRef = useRef<ReturnType<typeof setInterval>[]>([]);
    const bannerOpacity = useSharedValue(0);

    const latestDimsRef = useRef({ width, height });
    latestDimsRef.current = { width, height };

    const latestColorsRef = useRef<string[]>(FALLBACK_COLORS);
    const themeColors = [accent.primary, accent.primaryMuted].filter((c) =>
        /^#[0-9a-f]{3,8}$/i.test(c)
    );
    latestColorsRef.current = themeColors.length > 0 ? themeColors : FALLBACK_COLORS;

    useEffect(() => {
        const unsubscribe = subscribeCelebration((event) => {
            const totalBursts = event.allTodayCompleted ? 5 : 3;
            const intervalMs = event.allTodayCompleted ? 240 : 250;
            const durationMs = event.allTodayCompleted ? 1400 : 1250;

            let fired = 0;

            const fireNext = () => {
                if (fired >= totalBursts) return false;
                fired += 1;

                const progress = fired / totalBursts;
                const baseCount = event.allTodayCompleted ? 18 : 14;
                const minCount = event.allTodayCompleted ? 10 : 8;
                const particleCount = Math.max(
                    minCount,
                    Math.round(baseCount * (1 - progress * 0.3))
                );

                const { width: w, height: h } = latestDimsRef.current;
                const burstId = `burst-${event.id}-${fired}`;

                const burst: BurstSpec = {
                    id: burstId,
                    originX: randomInRange(0.15, 0.85) * w,
                    originY: randomInRange(0.18, 0.55) * h,
                    durationMs,
                    particles: createBurstParticles(
                        burstId,
                        particleCount,
                        latestColorsRef.current
                    ),
                };

                setBursts((prev) => [...prev, burst]);

                const cleanupTimer = setTimeout(() => {
                    setBursts((prev) => prev.filter((b) => b.id !== burstId));
                }, durationMs + 120);
                timersRef.current.push(cleanupTimer);

                return fired < totalBursts;
            };

            fireNext();
            const interval = setInterval(() => {
                if (!fireNext()) {
                    clearInterval(interval);
                }
            }, intervalMs);
            intervalsRef.current.push(interval);

            if (event.allTodayCompleted) {
                setShowGrandFinaleBanner(true);
                bannerOpacity.value = withTiming(1, { duration: 220 });
                const hideTimer = setTimeout(() => {
                    bannerOpacity.value = withTiming(0, { duration: 260 });
                    const removeTimer = setTimeout(() => {
                        setShowGrandFinaleBanner(false);
                    }, 280);
                    timersRef.current.push(removeTimer);
                }, 2600);
                timersRef.current.push(hideTimer);
            }
        });

        return () => {
            unsubscribe();
            timersRef.current.forEach(clearTimeout);
            intervalsRef.current.forEach(clearInterval);
            timersRef.current = [];
            intervalsRef.current = [];
        };
    }, [bannerOpacity]);

    const bannerAnimatedStyle = useAnimatedStyle(() => ({
        opacity: bannerOpacity.value,
        transform: [{ translateY: (1 - bannerOpacity.value) * -12 }],
    }));

    if (bursts.length === 0 && !showGrandFinaleBanner) {
        return null;
    }

    return (
        <View style={styles.container} pointerEvents="none">
            {bursts.map((burst) => (
                <FireworkBurst key={burst.id} burst={burst} />
            ))}

            {showGrandFinaleBanner && (
                <Animated.View
                    style={[
                        styles.banner,
                        {
                            top: insets.top + 12,
                            backgroundColor: isDark ? '#18181B' : '#FFFFFF',
                            borderColor: accent.primary,
                        },
                        bannerAnimatedStyle,
                    ]}
                >
                    <Text style={[styles.bannerTitle, { color: colors.textPrimary }]}>
                        ¡Todo listo por hoy! 🎉
                    </Text>
                    <Text style={[styles.bannerSubtitle, { color: colors.textSecondary }]}>
                        Completaste todas tus actividades pendientes.
                    </Text>
                </Animated.View>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 9999,
        elevation: 9999,
    },
    particle: {
        position: 'absolute',
        top: 0,
        left: 0,
    },
    banner: {
        position: 'absolute',
        alignSelf: 'center',
        paddingHorizontal: 16,
        paddingVertical: 10,
        borderRadius: 14,
        borderWidth: 1,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.18,
        shadowRadius: 10,
        elevation: 8,
        maxWidth: '88%',
    },
    bannerTitle: {
        fontSize: 14,
        fontWeight: '700',
        textAlign: 'center',
    },
    bannerSubtitle: {
        fontSize: 12,
        marginTop: 2,
        textAlign: 'center',
    },
});
