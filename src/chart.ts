import { money } from "./shared";
export function setUpChart(
  canvas: HTMLCanvasElement,
  tip: HTMLDivElement,
  values: number[],
  labels: string[],
  ticks: string[],
) {
  const parent = canvas.parentElement!;
  let points: { x: number; y: number }[] = [];
  let active = -1;
  const highest = Math.max(...values) / 100;
  const increment =
    [
      1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2500, 5000, 10000,
      50000, 100000,
    ].find((value) => value * 4 >= highest) || Math.ceil(highest / 4);
  const maximum = increment * 4;
  const prefix = "RM ";
  const compactNumber = new Intl.NumberFormat("en-MY", {
    notation: "compact",
    maximumFractionDigits: 1,
  });

  function draw() {
    const width = parent.clientWidth,
      height = parent.clientHeight;
    if (!width || !height) return;
    const scale = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const context = canvas.getContext("2d")!;
    const theme = getComputedStyle(document.documentElement);
    const color = (property: string) => theme.getPropertyValue(property).trim();
    context.scale(scale, scale);
    context.font = "11px Geist, system-ui, sans-serif";
    context.textBaseline = "middle";
    const left =
      Math.ceil(
        context.measureText(prefix + compactNumber.format(maximum)).width,
      ) + 10;
    const right =
      width - Math.max(11, context.measureText(ticks.at(-1)!).width / 2 + 2);
    const top = 10,
      bottom = height - 23;
    const plotHeight = bottom - top;
    for (let line = 0; line <= 4; line++) {
      const y = top + (line / 4) * plotHeight;
      context.fillStyle = color("--muted");
      context.textAlign = "left";
      context.fillText(
        prefix + compactNumber.format(maximum - line * increment),
        0,
        y,
      );
      context.strokeStyle = color("--line");
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(left, y);
      context.lineTo(right, y);
      context.stroke();
    }
    points = values.map((cents, index) => ({
      x:
        values.length < 2
          ? (left + right) / 2
          : left + (index / (values.length - 1)) * (right - left),
      y: bottom - (cents / 100 / maximum) * plotHeight,
    }));
    const divisions = Math.min(
      values.length,
      Math.max(2, Math.floor((right - left) / 60) + 1),
      12,
    );
    for (let label = 0; label < divisions; label++) {
      const index =
        divisions === 1
          ? 0
          : Math.round((label * (values.length - 1)) / (divisions - 1));
      context.fillStyle = color("--muted");
      context.textAlign = "center";
      context.fillText(ticks[index], points[index].x, bottom + 14);
    }
    const trace = () => {
      context.moveTo(points[0].x, points[0].y);
      for (let index = 1; index < points.length; index++) {
        const previous = points[index - 1],
          next = points[index];
        const middle = (previous.x + next.x) / 2;
        context.bezierCurveTo(
          middle,
          previous.y,
          middle,
          next.y,
          next.x,
          next.y,
        );
      }
    };
    if (points.length > 1) {
      context.beginPath();
      trace();
      context.lineTo(points.at(-1)!.x, bottom);
      context.lineTo(points[0].x, bottom);
      context.closePath();
      const shade = context.createLinearGradient(0, top, 0, bottom);
      shade.addColorStop(0, color("--chart-fill"));
      shade.addColorStop(1, color("--chart-fade"));
      context.fillStyle = shade;
      context.fill();
      context.beginPath();
      trace();
      context.lineWidth = 2.2;
      context.lineJoin = "round";
      context.strokeStyle = color("--accent");
      context.stroke();
    }
    if (active >= 0 || points.length === 1) {
      const { x, y } = points[Math.max(0, active)];
      context.beginPath();
      context.moveTo(x, y);
      context.lineTo(x, bottom);
      context.strokeStyle = color("--chart-guide");
      context.lineWidth = 1;
      context.stroke();
      context.beginPath();
      context.arc(x, y, 4, 0, Math.PI * 2);
      context.fillStyle = color("--accent");
      context.fill();
    }
  }

  canvas.onpointermove = (event) => {
    if (!points.length) return;
    const x = event.clientX - canvas.getBoundingClientRect().left;
    let best = 0;
    points.forEach((point, index) => {
      if (Math.abs(point.x - x) < Math.abs(points[best].x - x)) best = index;
    });
    active = best;
    const point = points[best];
    tip.textContent = labels[best] + " · " + money(values[best]);
    tip.hidden = false;
    const half = tip.offsetWidth / 2;
    tip.style.left =
      Math.max(half, Math.min(point.x, parent.clientWidth - half)) + "px";
    tip.style.top = Math.max(0, point.y - 37) + "px";
    draw();
  };
  canvas.onpointerleave = () => {
    active = -1;
    tip.hidden = true;
    draw();
  };
  const chartObserver = new ResizeObserver(draw);
  chartObserver.observe(parent);
  draw();
  return () => {
    chartObserver.disconnect();
    canvas.onpointermove = canvas.onpointerleave = null;
    tip.hidden = true;
  };
}
