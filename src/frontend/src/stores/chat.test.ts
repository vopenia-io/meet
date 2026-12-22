import { beforeEach, describe, expect, it } from 'vitest'
import type { ReceivedChatMessage } from '@livekit/components-core'
import {
  appendLocalNote,
  appendNewMessages,
  chatStore,
  resetChatStore,
} from './chat'

const message = (id: string, timestamp: number): ReceivedChatMessage =>
  ({ id, message: `text ${id}`, timestamp }) as ReceivedChatMessage

const shown = () => chatStore.rows.map((r) => r.message)

describe('appendNewMessages', () => {
  beforeEach(() => resetChatStore())

  it('copies each message once', () => {
    const messages = [message('a', 1)]
    appendNewMessages(messages)
    messages.push(message('b', 2))
    appendNewMessages(messages)
    appendNewMessages(messages)
    expect(shown()).toEqual(['text a', 'text b'])
  })

  it('shows the message that follows a local note', () => {
    const messages = [message('a', 1)]
    appendNewMessages(messages)
    appendLocalNote('Move requested')
    messages.push(message('b', 2))
    appendNewMessages(messages)
    expect(shown()).toEqual(['text a', 'Move requested', 'text b'])
  })

  it('loses no message after several local notes', () => {
    const messages: ReceivedChatMessage[] = []
    appendLocalNote('Move requested')
    appendLocalNote('No other server to move to')
    appendLocalNote('Move requested')
    messages.push(message('a', 1), message('b', 2))
    appendNewMessages(messages)
    appendLocalNote('Moved')
    messages.push(message('c', 3))
    appendNewMessages(messages)
    expect(shown()).toEqual([
      'Move requested',
      'No other server to move to',
      'Move requested',
      'text a',
      'text b',
      'Moved',
      'text c',
    ])
  })

  it('starts again from the first message after a reset', () => {
    appendLocalNote('Move requested')
    appendNewMessages([message('a', 1), message('b', 2)])
    resetChatStore()
    expect(chatStore.consumed).toBe(0)
    appendNewMessages([message('c', 3)])
    expect(shown()).toEqual(['text c'])
  })
})
