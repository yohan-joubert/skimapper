// Digisnow (Serre Chevalier): lift openings published on an MQTT broker over a websocket, as the resort's
// interactive map reads them. No runtime imports: this file also runs in the Vercel function
// (api/lift-status.ts), which imports it with a .js extension.
import type { LiftState, LiftStatusEntry, ResortLiftStatus } from './lumiplan.js'

export const DIGISNOW_BROKER = 'wss://wss.mqtt.digibox.app/mqtt'

/** `poulpe/DigiSnow/<domain>/assets/all` (retained): sectors, each with its lifts. Only what we read. */
export type DigisnowAssets = Record<
  string,
  {
    name?: string
    lastUpdated?: string
    lifts?: { name: string; type?: string; openingStatus?: string; openingHours?: string }[]
  }
>

/** Digisnow lift codes, as the French names feedLiftType() reads. */
const TYPE: Record<string, string> = {
  TC: 'Télécabine',
  TPH: 'Téléphérique',
  TSD: 'Télésiège débrayable',
  TS: 'Télésiège',
  TK: 'Téléski',
  TLC: 'Télécorde',
  TR: 'Tapis',
}

function state(status: string | undefined): LiftState {
  if (status === 'open') return 'OPEN'
  if (status === 'should-open') return 'EXPECTED'
  return 'CLOSED'
}

export function parseDigisnowAssets(assets: DigisnowAssets): Omit<ResortLiftStatus, 'fetchedAtEpochMs'> {
  const lifts: LiftStatusEntry[] = []
  let updatedAt: string | null = null
  for (const sector of Object.values(assets)) {
    if (!sector.lifts?.length) continue
    if (sector.lastUpdated && (!updatedAt || sector.lastUpdated > updatedAt)) updatedAt = sector.lastUpdated
    for (const l of sector.lifts)
      lifts.push({
        name: l.name.replace(/\s+/g, ' ').trim(),
        type: TYPE[l.type ?? ''] ?? '',
        state: state(l.openingStatus),
        hours: l.openingHours?.replace('-', ' - ') || null,
        sector: sector.name ?? null,
      })
  }
  return { updatedAt, lifts }
}

// --- A minimal MQTT 3.1 client: connect, subscribe to one topic, return its retained message. ---

const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s)

function str(s: string): number[] {
  const b = utf8(s)
  return [b.length >> 8, b.length & 0xff, ...b]
}

function packet(type: number, body: number[]): Uint8Array {
  const len: number[] = []
  let n = body.length
  do {
    let byte = n % 128
    n = Math.floor(n / 128)
    if (n > 0) byte |= 0x80
    len.push(byte)
  } while (n > 0)
  return new Uint8Array([type, ...len, ...body])
}

/** Splits complete MQTT packets off the front of [buf]; returns them and what's left. */
export function readPackets(buf: Uint8Array): { packets: { type: number; flags: number; body: Uint8Array }[]; rest: Uint8Array } {
  const packets: { type: number; flags: number; body: Uint8Array }[] = []
  let i = 0
  for (;;) {
    if (buf.length - i < 2) break
    let len = 0
    let mult = 1
    let j = i + 1
    let complete = false
    while (j < buf.length && j < i + 5) {
      const byte = buf[j++]
      len += (byte & 0x7f) * mult
      mult *= 128
      if (!(byte & 0x80)) {
        complete = true
        break
      }
    }
    if (!complete || buf.length < j + len) break
    packets.push({ type: buf[i] >> 4, flags: buf[i] & 0x0f, body: buf.subarray(j, j + len) })
    i = j + len
  }
  return { packets, rest: buf.subarray(i) }
}

export interface MqttLogin {
  username: string
  password: string
}

/** The retained message of [topic] on [broker] (MQTT 3.1 over a websocket), as text. */
export function mqttRetained(broker: string, topic: string, login: MqttLogin, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(broker, 'mqttv3.1')
    ws.binaryType = 'arraybuffer'
    let buf: Uint8Array = new Uint8Array(0)
    const done = (error: Error | null, text?: string) => {
      clearTimeout(timer)
      try {
        if (ws.readyState === WebSocket.OPEN) ws.send(new Uint8Array([0xe0, 0x00])) // DISCONNECT
        ws.close()
      } catch {
        // already closed
      }
      if (error) reject(error)
      else resolve(text!)
    }
    const timer = setTimeout(() => done(new Error('The lift status server took too long to answer')), timeoutMs)
    ws.onopen = () => {
      const clientId = `skimapper${Math.random().toString(36).slice(2, 12)}` // MQTT 3.1: at most 23 characters
      // CONNECT: protocol MQIsdp v3, flags username + password + clean session, keep-alive 60 s.
      ws.send(packet(0x10, [...str('MQIsdp'), 3, 0xc2, 0, 60, ...str(clientId), ...str(login.username), ...str(login.password)]))
    }
    ws.onmessage = (e: MessageEvent) => {
      const data = new Uint8Array(e.data as ArrayBuffer)
      const joined = new Uint8Array(buf.length + data.length)
      joined.set(buf)
      joined.set(data, buf.length)
      const { packets, rest } = readPackets(joined)
      buf = rest
      for (const p of packets) {
        if (p.type === 2) {
          // CONNACK: return code 0 is accepted.
          if (p.body[1] !== 0) return done(new Error(`The lift status server refused the connection (code ${p.body[1]})`))
          ws.send(packet(0x82, [0, 1, ...str(topic), 0])) // SUBSCRIBE, packet id 1, QoS 0
        } else if (p.type === 3) {
          const topicLength = (p.body[0] << 8) | p.body[1]
          const got = new TextDecoder().decode(p.body.subarray(2, 2 + topicLength))
          const qos = (p.flags >> 1) & 3
          const start = 2 + topicLength + (qos > 0 ? 2 : 0)
          if (got === topic) return done(null, new TextDecoder().decode(p.body.subarray(start)))
        }
      }
    }
    ws.onerror = () => done(new Error('The lift status server could not be reached'))
    ws.onclose = () => done(new Error('The lift status server closed the connection'))
  })
}

/** Serre Chevalier-style Digisnow domain: its lift openings. */
export async function fetchDigisnowLifts(domain: string, login: MqttLogin, timeoutMs: number): Promise<Omit<ResortLiftStatus, 'fetchedAtEpochMs'>> {
  const text = await mqttRetained(DIGISNOW_BROKER, `poulpe/DigiSnow/${domain}/assets/all`, login, timeoutMs)
  return parseDigisnowAssets(JSON.parse(text) as DigisnowAssets)
}
