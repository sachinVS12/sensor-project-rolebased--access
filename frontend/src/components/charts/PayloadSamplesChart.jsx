import { useEffect, useRef, useState } from 'react';

export default function PayloadSamplesChart({ payloadHistory }) {
    const [hoverData, setHoverData] = useState(null);
    const [zoom, setZoom] = useState({ scale: 1, offsetX: 0, offsetY: 0 });
    const [isDragging, setIsDragging] = useState(false);
    const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
    const [lockScroll, setLockScroll] = useState(false);
    const svgRef = useRef(null);

    // Handle scroll lock with passive: false
    useEffect(() => {
        const svg = svgRef.current;
        if (!svg) return;

        const handleWheelEvent = (e) => {
            if (lockScroll) {
                e.preventDefault();
                e.stopPropagation();
                // Handle zoom
                const rect = svg.getBoundingClientRect();
                const mouseX = e.clientX - rect.left;
                const mouseY = e.clientY - rect.top;

                const scaleAmount = e.deltaY > 0 ? 0.9 : 1.1;
                const newScale = Math.max(0.5, Math.min(10, zoom.scale * scaleAmount));

                const scaleChange = newScale / zoom.scale;
                const newOffsetX = mouseX - (mouseX - zoom.offsetX) * scaleChange;
                const newOffsetY = mouseY - (mouseY - zoom.offsetY) * scaleChange;

                setZoom({ scale: newScale, offsetX: newOffsetX, offsetY: newOffsetY });
            }
        };

        svg.addEventListener('wheel', handleWheelEvent, { passive: false });

        return () => {
            svg.removeEventListener('wheel', handleWheelEvent, { passive: false });
        };
    }, [lockScroll, zoom]);

    if (!payloadHistory || payloadHistory.length === 0) {
        return (
            <div className="p-5 text-center text-[color:var(--c-text-2)]">
                No payload data yet. Waiting for sensor messages...
            </div>
        );
    }

    // Get the latest payload with samples
    const latestPayload = payloadHistory[payloadHistory.length - 1];
    const samples = latestPayload.samples || [];

    if (samples.length === 0) {
        return (
            <div className="p-5 text-center text-[color:var(--c-text-2)]">
                No samples in payload.
            </div>
        );
    }

    // Apply moving average smoothing (window size 5)
    const smoothedSamples = samples.map((val, i) => {
        const start = Math.max(0, i - 2);
        const end = Math.min(samples.length, i + 3);
        const window = samples.slice(start, end);
        return window.reduce((a, b) => a + b, 0) / window.length;
    });

    const width = 1000;
    const height = 400;
    const padding = 50;
    const chartWidth = width - padding * 2;
    const chartHeight = height - padding * 2;

    const minVal = Math.min(...smoothedSamples);
    const maxVal = Math.max(...smoothedSamples);
    const range = maxVal - minVal || 1;

    // Apply zoom transformation
    const transform = `translate(${zoom.offsetX}, ${zoom.offsetY}) scale(${zoom.scale})`;

    // Calculate points for the line using smoothed data
    const points = smoothedSamples.map((val, i) => {
        const x = padding + (i / (smoothedSamples.length - 1 || 1)) * chartWidth;
        const y = padding + chartHeight - ((val - minVal) / range) * chartHeight;
        return { x, y, val, index: i, originalVal: samples[i] };
    });

    const pointsString = points.map(p => `${p.x},${p.y}`).join(' ');

    // Handle mouse wheel zoom
    const handleWheel = (e) => {
        if (lockScroll) {
            e.preventDefault();
            e.stopPropagation();
        }
        const svg = e.currentTarget;
        const rect = svg.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;

        const scaleAmount = e.deltaY > 0 ? 0.9 : 1.1;
        const newScale = Math.max(0.5, Math.min(10, zoom.scale * scaleAmount));

        // Calculate new offset to zoom towards mouse position
        const scaleChange = newScale / zoom.scale;
        const newOffsetX = mouseX - (mouseX - zoom.offsetX) * scaleChange;
        const newOffsetY = mouseY - (mouseY - zoom.offsetY) * scaleChange;

        setZoom({ scale: newScale, offsetX: newOffsetX, offsetY: newOffsetY });
    };

    // Handle mouse drag for panning
    const handleMouseDown = (e) => {
        setIsDragging(true);
        setDragStart({ x: e.clientX - zoom.offsetX, y: e.clientY - zoom.offsetY });
    };

    // Handle mouse move for tooltip
    const handleMouseMove = (e) => {
        const svg = e.currentTarget;
        const rect = svg.getBoundingClientRect();
        const scaleX = width / rect.width;
        const scaleY = height / rect.height;
        const mouseX = (e.clientX - rect.left) * scaleX;
        const mouseY = (e.clientY - rect.top) * scaleY;

        if (isDragging) {
            setZoom({
                ...zoom,
                offsetX: e.clientX - dragStart.x,
                offsetY: e.clientY - dragStart.y
            });
            return;
        }

        // Find closest point (account for zoom)
        let closestPoint = null;
        let minDist = Infinity;

        points.forEach(p => {
            const transformedX = p.x * zoom.scale + zoom.offsetX;
            const dist = Math.abs(transformedX - mouseX);
            if (dist < minDist && dist < 20 / zoom.scale) {
                minDist = dist;
                closestPoint = p;
            }
        });

        if (closestPoint) {
            setHoverData({
                x: closestPoint.x * zoom.scale + zoom.offsetX,
                y: closestPoint.y * zoom.scale + zoom.offsetY,
                value: closestPoint.originalVal,
                smoothedValue: closestPoint.val,
                index: closestPoint.index,
                screenX: e.clientX,
                screenY: e.clientY
            });
        } else {
            setHoverData(null);
        }
    };

    const handleMouseUp = () => {
        setIsDragging(false);
    };

    const handleMouseLeave = () => {
        setIsDragging(false);
        setHoverData(null);
    };

    const resetZoom = () => {
        setZoom({ scale: 1, offsetX: 0, offsetY: 0 });
    };

    return (
        <div>
            <div className="mb-2.5 text-[14px] text-[color:var(--c-text-2)]">
                Latest payload: {samples.length} samples | Avg: {latestPayload.avg} | Min: {latestPayload.min} | Max: {latestPayload.max} | Battery: {latestPayload.battery}V
                {hoverData && <span className="ml-[15px] text-[#ff6b6b] font-bold">Hovered Value: {hoverData.value}</span>}
                <button
                    onClick={resetZoom}
                    className="ml-[15px] py-1 px-2 text-[12px] cursor-pointer bg-[color:var(--c-border)] text-[color:var(--c-text)] border-none rounded-[4px]"
                >
                    Reset Zoom
                </button>
                <button
                    onClick={() => setLockScroll(!lockScroll)}
                    className={`ml-2.5 py-1 px-2 text-[12px] cursor-pointer text-white border-none rounded-[4px] ${lockScroll ? 'bg-[#ff6b6b]' : 'bg-[#4CAF50]'}`}
                >
                    {lockScroll ? '🔓 Unlock' : '🔒 Lock Scroll'}
                </button>
                <span className="ml-2.5 text-[12px] text-[color:var(--c-muted)]">
                    (Scroll to zoom, drag to pan)
                </span>
            </div>
            <div className={`relative border-2 border-[color:var(--c-border)] rounded-[8px] p-2.5 max-[480px]:p-1 ${lockScroll ? 'overflow-hidden' : 'overflow-visible'}`}>
                <svg
                    ref={svgRef}
                    width="100%"
                    viewBox={`0 0 ${width} ${height}`}
                    className={`block w-full h-auto touch-pan-y overflow-visible ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
                    onMouseDown={handleMouseDown}
                    onMouseMove={handleMouseMove}
                    onMouseUp={handleMouseUp}
                    onMouseLeave={handleMouseLeave}
                >
                    <g transform={transform}>
                        {/* Grid lines - horizontal */}
                        {[0, 0.2, 0.4, 0.6, 0.8, 1].map(p => (
                            <line
                                key={`h-${p}`}
                                x1={padding}
                                y1={padding + p * chartHeight}
                                x2={width - padding}
                                y2={padding + p * chartHeight}
                                stroke="var(--c-border)"
                                strokeWidth="1"
                            />
                        ))}
                        {/* Grid lines - vertical */}
                        {[0, 0.2, 0.4, 0.6, 0.8, 1].map(p => (
                            <line
                                key={`v-${p}`}
                                x1={padding + p * chartWidth}
                                y1={padding}
                                x2={padding + p * chartWidth}
                                y2={height - padding}
                                stroke="var(--c-border)"
                                strokeWidth="1"
                            />
                        ))}
                        {/* Y-axis labels */}
                        {[0, 0.2, 0.4, 0.6, 0.8, 1].map(p => {
                            const val = maxVal - p * range;
                            return (
                                <text
                                    key={`yl-${p}`}
                                    x={padding - 10}
                                    y={padding + p * chartHeight + 5}
                                    textAnchor="end"
                                    fontSize="11"
                                    fill="var(--c-text-2)"
                                >
                                    {val.toFixed(0)}
                                </text>
                            );
                        })}
                        {/* X-axis labels */}
                        {[0, 0.2, 0.4, 0.6, 0.8, 1].map(p => {
                            const idx = Math.floor(p * (samples.length - 1));
                            return (
                                <text
                                    key={`xl-${p}`}
                                    x={padding + p * chartWidth}
                                    y={height - padding + 20}
                                    textAnchor="middle"
                                    fontSize="11"
                                    fill="var(--c-text-2)"
                                >
                                    {idx}
                                </text>
                            );
                        })}
                        {/* Main line */}
                        <polyline
                            points={pointsString}
                            fill="none"
                            stroke="#ff6b6b"
                            strokeWidth="2"
                            strokeLinejoin="round"
                            strokeLinecap="round"
                        />
                        {/* Data points (show every 5th point to avoid clutter) */}
                        {points.filter((_, i) => i % 5 === 0 || i === points.length - 1).map((p, i) => (
                            <circle
                                key={i}
                                cx={p.x}
                                cy={p.y}
                                r="3"
                                fill="#ff6b6b"
                                stroke="white"
                                strokeWidth="1"
                            />
                        ))}
                        {/* Hover indicator line */}
                        {hoverData && (
                            <line
                                x1={hoverData.x / zoom.scale - zoom.offsetX / zoom.scale}
                                y1={padding}
                                x2={hoverData.x / zoom.scale - zoom.offsetX / zoom.scale}
                                y2={height - padding}
                                stroke="var(--c-muted)"
                                strokeWidth="1"
                                strokeDasharray="4"
                            />
                        )}
                        {/* Hover indicator circle */}
                        {hoverData && (
                            <circle
                                cx={hoverData.x / zoom.scale - zoom.offsetX / zoom.scale}
                                cy={hoverData.y / zoom.scale - zoom.offsetY / zoom.scale}
                                r="6"
                                fill="#ff6b6b"
                                stroke="white"
                                strokeWidth="2"
                            />
                        )}
                        {/* Start and end labels */}
                        <text x={padding} y={padding - 10} fontSize="12" fill="var(--c-text-2)">Start</text>
                        <text x={width - padding} y={padding - 10} fontSize="12" fill="var(--c-text-2)" textAnchor="end">End</text>
                    </g>
                </svg>
                {/* Tooltip */}
                {hoverData && (
                    <div
                        className="fixed bg-[color:rgba(15,_23,_42,_0.92)] text-white py-2.5 px-3.5 rounded-[10px] [box-shadow:0_10px_24px_rgba(15,_23,_42,_0.3)] border border-[color:rgba(255,_255,_255,_0.12)] leading-[1.5] text-[12px] pointer-events-none z-[1000] whitespace-nowrap" style={{ left: Math.max(8, Math.min(hoverData.screenX + 15, window.innerWidth - 200)), top: Math.max(8, hoverData.screenY - 10) }}
                    >
                        <div><strong>Value:</strong> {hoverData.value}</div>
                        <div><strong>Smoothed:</strong> {hoverData.smoothedValue.toFixed(2)}</div>
                        <div><strong>Sample Index:</strong> {hoverData.index}</div>
                    </div>
                )}
            </div>
        </div>
    );
}
