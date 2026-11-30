import type { ClassifyInput, Classification } from './types.ts';

export function classify(i: ClassifyInput): Classification {
  const v = i.value;
  const obj = (typeof v === 'object' && v !== null && !Array.isArray(v)) ? v : undefined;

  if (obj !== undefined) {
    const d = obj.delivery;
    if (d === 'telemetry') return { kind: 'telemetry', certain: true, reason: 'payload delivery "telemetry"' };
    if (d === 'transactional' || d === 'event') return { kind: 'transactional', certain: true, reason: `payload delivery "${d}"` };
  }

  if (i.stream !== undefined) {
    if (/TELEMETRY|METRIC/i.test(i.stream)) return { kind: 'telemetry', certain: true, reason: `stream ${i.stream}` };
    if (/TRANSACTION|EVENT|BUSINESS|ORDER/i.test(i.stream)) return { kind: 'transactional', certain: true, reason: `stream ${i.stream}` };
  }

  if (i.kafka?.key === true) return { kind: 'transactional', certain: false, reason: 'Kafka messages carry a key' };
  if (i.kafka?.compacted === true) return { kind: 'transactional', certain: false, reason: 'compacted topic' };

  if (obj !== undefined) {
    for (const f of ['msgId', 'eventType', 'id']) {
      if (Object.prototype.hasOwnProperty.call(obj, f)) return { kind: 'transactional', certain: false, reason: `payload carries "${f}"` };
    }
  }

  if (i.mqtt?.retained === true) return { kind: 'transactional', certain: false, reason: 'retained message' };
  if (i.mqtt !== undefined && i.mqtt.qos >= 1) return { kind: 'transactional', certain: false, reason: `QoS ${i.mqtt.qos}` };

  if (i.times.length >= 5) {
    const d: number[] = [];
    for (let k = 0; k < i.times.length - 1; k++) d.push((i.times[k + 1] as number) - (i.times[k] as number));
    const m = d.reduce((a, b) => a + b, 0) / d.length;
    if (m > 0) {
      const cv = Math.sqrt(d.reduce((a, b) => a + (b - m) ** 2, 0) / d.length) / m;
      if (cv < 0.5) return { kind: 'telemetry', certain: false, reason: `steady rate (cv ${cv.toFixed(2)})` };
      return { kind: 'transactional', certain: false, reason: `sporadic (cv ${cv.toFixed(2)})` };
    }
  }

  return { kind: 'unknown', certain: false, reason: 'no hint' };
}
