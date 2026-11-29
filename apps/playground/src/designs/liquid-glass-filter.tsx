import { useEffect, useMemo } from 'react';

/**
 * True lens refraction for the Liquid Glass preset, after
 * https://aave.com/design/building-glass-for-the-web.
 */
const MAP_W = 560;
const MAP_H = 320;
const RADIUS = 36;
const DEPTH = 28;
const CURVE = 2.4;

const roundedRectSDF = function roundedRectSDF(x: number, y: number): number {
	const qx = Math.abs(x - MAP_W / 2) - (MAP_W / 2 - RADIUS);
	const qy = Math.abs(y - MAP_H / 2) - (MAP_H / 2 - RADIUS);
	const ax = Math.max(qx, 0);
	const ay = Math.max(qy, 0);
	return Math.min(Math.max(qx, qy), 0) + Math.hypot(ax, ay) - RADIUS;
};

const generateDisplacementMap = function generateDisplacementMap():
	| string
	| null {
	const canvas = document.createElement('canvas');
	canvas.width = MAP_W;
	canvas.height = MAP_H;
	const ctx = canvas.getContext('2d');
	if (!ctx) {
		return null;
	}

	const image = ctx.createImageData(MAP_W, MAP_H);
	const { data } = image;

	for (let y = 0; y < MAP_H; y += 1) {
		for (let x = 0; x < MAP_W; x += 1) {
			const inside = -roundedRectSDF(x + 0.5, y + 0.5);
			let dx = 0;
			let dy = 0;

			if (inside >= 0 && inside < DEPTH) {
				const strength = (1 - inside / DEPTH) ** CURVE;
				let nx =
					roundedRectSDF(x + 1.5, y + 0.5) - roundedRectSDF(x - 0.5, y + 0.5);
				let ny =
					roundedRectSDF(x + 0.5, y + 1.5) - roundedRectSDF(x + 0.5, y - 0.5);
				const len = Math.hypot(nx, ny) || 1;
				nx /= len;
				ny /= len;
				dx = nx * strength;
				dy = ny * strength;
			}

			const i = (y * MAP_W + x) * 4;
			data[i] = Math.round(128 + dx * 127);
			data[i + 1] = Math.round(128 + dy * 127);
			data[i + 2] = 128;
			data[i + 3] = 255;
		}
	}

	ctx.putImageData(image, 0, 0);
	return canvas.toDataURL('image/png');
};

const supportsBackdropRefraction =
	function supportsBackdropRefraction(): boolean {
		if (
			typeof CSS === 'undefined' ||
			!CSS.supports('backdrop-filter', 'url(#f) blur(1px)')
		) {
			return false;
		}
		return 'chrome' in window;
	};

export const LiquidGlassFilter = () => {
	const mapUri = useMemo<string | null>(
		() => (supportsBackdropRefraction() ? generateDisplacementMap() : null),
		[]
	);

	useEffect(() => {
		if (!mapUri) {
			return;
		}
		document.documentElement.classList.add('lg-refract');
		return () => {
			document.documentElement.classList.remove('lg-refract');
		};
	}, [mapUri]);

	if (!mapUri) {
		return null;
	}

	return (
		<svg
			aria-hidden
			height="0"
			style={{ position: 'absolute' }}
			width="0"
		>
			<title>Liquid glass refraction filter</title>
			<filter
				colorInterpolationFilters="sRGB"
				height="100%"
				id="inth-liquid-glass"
				width="100%"
				x="0"
				y="0"
			>
				<feImage
					height="100%"
					href={mapUri}
					preserveAspectRatio="none"
					result="map"
					width="100%"
					x="0"
					y="0"
				/>
				<feDisplacementMap
					in="SourceGraphic"
					in2="map"
					scale="36"
					xChannelSelector="R"
					yChannelSelector="G"
				/>
			</filter>
		</svg>
	);
};
