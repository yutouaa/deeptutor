import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import ConsultationTabBody from '@/components/chat/home/ConsultationTabBody'
import type { StreamEvent } from '@/features/chat/model/protocol'

const fixture = vi.hoisted(() => ({
  send: vi.fn<(body: string) => boolean>(() => true),
  frame: null as null | ((event: { data: string }) => void),
  disconnect: null as null | (() => void),
  operation: vi.fn(),
  settlement: vi.fn(),
  userId: 'student',
}))
vi.mock('@/hooks/useAuthStatus', () => ({ useAuthStatus: () => ({ loading: false, statusAvailable: true, enabled: true, isAdmin: false, userId: fixture.userId }) }))
vi.mock('@/features/plans/MyPlanSection', () => ({ usePlanAdmission: () => ({ allowed: true }), PlanAdmissionStatus: () => null }))
vi.mock('@/features/plans/api', async original => ({ ...(await original<typeof import('@/features/plans/api')>()), fetchPlanOperation: fixture.operation, fetchSettlement: fixture.settlement }))
const translate = vi.hoisted(() => (key: string) => key)
const autoScroll = vi.hoisted(() => ({
  containerRef: { current: null },
  shouldAutoScrollRef: { current: true },
  handleScroll: () => {},
  scrollToBottom: () => {},
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: translate, i18n: { language: 'en' } }),
}))
vi.mock('@/features/chat/trace', () => ({
  AssistantActivity: () => null,
  getTraceMeta: (event: StreamEvent) => event.metadata || {},
}))
vi.mock('@/components/chat/home/SubagentTabBody', () => ({
  default: () => <div>Local agent input</div>,
}))
vi.mock('next/dynamic', () => ({
  default:
    () =>
    ({ content }: { content: string }) => <div>{content}</div>,
}))
vi.mock('@/lib/api', () => ({ wsUrl: (path: string) => path }))
vi.mock('@/hooks/useChatAutoScroll', () => ({
  useChatAutoScroll: () => autoScroll,
}))
vi.mock('@/components/chat/home/TurnNavigator', () => ({ TurnNavigator: () => null }))
vi.mock('@/lib/reconnecting-websocket', () => ({
  ReconnectingWebSocket: class {
    connected = true
    constructor(
      _url: string,
      private options: { onOpen: () => void; onMessage: typeof fixture.frame; onDisconnect: () => void }
    ) {
      fixture.frame = options.onMessage
      fixture.disconnect = options.onDisconnect
    }
    start() {
      this.options.onOpen()
    }
    stop() {}
    send = fixture.send
  },
}))
vi.mock('@/lib/partners-api', () => ({
  getPartner: async () => ({ partner_id: 'frank', name: 'Frank', emoji: '🦊' }),
  getPartnerHistory: async () => [{ role: 'user', content: 'Earlier question' }, { role: 'assistant', content: 'Earlier answer' }],
  getPartnerHistoryPage: async () => ({
    messages: [{ role: 'user', content: 'Earlier question' }, { role: 'assistant', content: 'Earlier answer' }],
    next_before: null,
    start: 0,
    total: 2,
  }),
  getPartnerCommands: async () => [],
}))
vi.mock('@/lib/attachment-limits', () => ({ useAttachmentLimits: () => ({ maxBytes: 1000000, maxCount: 5 }) }))
const invocation = {
  invocation_id: 'proposal',
  group_id: 'group',
  session_key: 'dt-test',
  parent_turn_id: 'turn',
  requester_partner_id: 'a',
  requester_partner_name: 'Alice',
  target_partner_id: 'b',
  target_partner_name: 'Bob',
  question: 'Can you check my assumption?',
  status: 'pending',
  created_at: '',
  updated_at: '',
  question_event_id: '',
  reply_event_id: '',
  error: '',
}
vi.mock('@/lib/partner-groups-api', async original => ({
  ...(await original<typeof import('@/lib/partner-groups-api')>()),
  getPartnerGroup: async () => ({
    group_id: 'group',
    name: 'Panel',
    member_ids: ['a', 'b'],
    members: [
      { partner_id: 'a', name: 'Alice' },
      { partner_id: 'b', name: 'Bob' },
    ],
    discussion_mode: 'panel_parallel',
  }),
  getPartnerGroupHistory: async () => [
    {
      event_id: 'answer',
      turn_id: 'turn',
      session_key: 'dt-test',
      role: 'partner',
      author_id: 'a',
      author_name: 'Alice',
      content: 'Initial answer',
      kind: 'message',
      events: [],
      mentions: [],
      invocation_id: 'proposal',
      invocation,
    },
  ],
  getPartnerGroupWhiteboard: async () => [],
}))
afterEach(() => {
  cleanup()
  fixture.send.mockClear()
  fixture.operation.mockReset()
  fixture.settlement.mockReset()
  fixture.userId = 'student'
})

it.each(['approve', 'reject'])(
  'reuses native group approval controls inside chat: %s',
  async decision => {
    const events: StreamEvent[] = [
      {
        type: 'progress',
        source: 'chat',
        stage: '',
        content: 'Panel',
        timestamp: 1,
        metadata: {
          trace_kind: 'subagent_event',
          subagent_kind: 'partner_group',
          partner_group_id: 'group',
          partner_group_session_key: 'dt-test',
        },
      },
    ]
    render(<ConsultationTabBody tabEvents={events} sessionId="chat" />)
    await screen.findByText('Can you check my assumption?')
    expect(screen.queryByText('Local agent input')).toBeNull()
    fireEvent.click(
      screen.getByRole('button', { name: decision === 'approve' ? 'Let them discuss' : 'Not now' })
    )
    const commands = () => fixture.send.mock.calls.map(([raw]) => JSON.parse(String(raw))).filter(body => body.action === decision + '_invocation')
    await waitFor(() => expect(commands()).toHaveLength(1))
    const originalId = commands()[0].operation_id
    if (decision === 'approve') {
      expect(originalId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
      expect(commands()[0]).toEqual({ action: 'approve_invocation', invocation_id: 'proposal', session_key: 'dt-test', operation_id: originalId })
    } else expect(commands()[0]).toEqual({ action: 'reject_invocation', invocation_id: 'proposal', session_key: 'dt-test' })
    act(() =>
      fixture.frame?.({
        data: JSON.stringify({
          type: 'invocation_updated',
          invocation: { ...invocation, status: decision === 'approve' ? 'completed' : 'rejected' },
        }),
      })
    )
    if (decision === 'approve') {
      act(() => fixture.frame?.({ data: JSON.stringify({ type: 'done', operation_id: originalId, result: {} }) }))
      await waitFor(() =>
        expect(screen.queryByRole('button', { name: 'Let them discuss' })).toBeNull()
      )
      act(() =>
        fixture.frame?.({
          data: JSON.stringify({
            type: 'partner_message',
            message: {
              event_id: 'followup',
              turn_id: 'followup-turn',
              role: 'partner',
              author_id: 'b',
              author_name: 'Bob',
              content: 'Follow-up result',
              kind: 'invocation_reply',
              events: [],
              invocation_id: 'second-proposal',
              invocation: { ...invocation, invocation_id: 'second-proposal', parent_turn_id: 'followup-turn', question: 'One more exchange?', status: 'pending' },
            },
          }),
        })
      )
      expect(await screen.findByText('Follow-up result')).toBeTruthy()
      expect(await screen.findByText('One more exchange?')).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Let them discuss' }))
      const next = commands()[1]
      expect(next.operation_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
      expect(next.operation_id).not.toBe(originalId)
      expect(next).toEqual({ action: 'approve_invocation', invocation_id: 'second-proposal', session_key: 'dt-test', operation_id: next.operation_id })
    } else expect(await screen.findByText('partners.invocationDeclined')).toBeTruthy()
  }
)


it('uses the native partner conversation for replay, live response and follow-up', async () => {
  const events: StreamEvent[] = [{ type: 'progress', source: 'chat', stage: '', content: 'Frank', timestamp: 1,
    metadata: { trace_kind: 'subagent_event', subagent_kind: 'partner', partner_id: 'frank', partner_session_key: 'dt-native', consult_index: 1 } }]
  render(<ConsultationTabBody tabEvents={events} sessionId="chat" />)
  expect(await screen.findByText('Earlier answer')).toBeTruthy()
  expect(screen.queryByText('Local agent input')).toBeNull()
  act(() => fixture.frame?.({ data: JSON.stringify({ type: 'ready' }) }))
  await waitFor(() => expect(fixture.send).toHaveBeenCalledWith(JSON.stringify({ action: 'attach', include_activity: false, session_key: 'dt-native' })))
  act(() => {
    fixture.frame?.({ data: JSON.stringify({ type: 'resuming' }) })
    fixture.frame?.({ data: JSON.stringify({ type: 'user_echo', content: 'DeepTutor question' }) })
    fixture.frame?.({ data: JSON.stringify({ type: 'content', content: 'Native partner answer' }) })
    fixture.frame?.({ data: JSON.stringify({ type: 'done' }) })
  })
  expect(await screen.findByText('Native partner answer')).toBeTruthy()
  const input = screen.getByPlaceholderText('Type a message...')
  fireEvent.change(input, { target: { value: 'My follow-up' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  const commands = () => fixture.send.mock.calls.map(([raw]) => JSON.parse(raw)).filter(body => body.content === 'My follow-up')
  await waitFor(() => expect(commands()).toHaveLength(1))
  const originalId = commands()[0].operation_id
  expect(originalId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
  expect(commands()[0]).toEqual({ content: 'My follow-up', session_key: 'dt-native', attachments: [], operation_id: originalId })
  act(() => fixture.frame?.({ data: JSON.stringify({ type: 'done', operation_id: originalId }) }))
  fireEvent.change(input, { target: { value: 'My follow-up' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  await waitFor(() => expect(commands()).toHaveLength(2))
  expect(commands()[1].operation_id).not.toBe(originalId)
})

const nativeEvents: StreamEvent[] = [{ type: 'progress', source: 'chat', stage: '', content: 'Frank', timestamp: 1, metadata: { trace_kind: 'subagent_event', subagent_kind: 'partner', partner_id: 'frank', partner_session_key: 'dt-native', consult_index: 1 } }]
const chargedCommands = () => fixture.send.mock.calls.map(([raw]) => JSON.parse(raw)).filter(body => body.content)
const emitNative = (frame: Record<string, unknown>) => act(() => fixture.frame?.({ data: JSON.stringify(frame) }))
async function sendNativeQuestion(question: string) {
  await screen.findByText('Earlier answer')
  emitNative({ type: 'ready' })
  const input = screen.getByPlaceholderText('Type a message...')
  await waitFor(() => expect(input).not.toBeDisabled())
  fireEvent.change(input, { target: { value: question } })
  fireEvent.keyDown(input, { key: 'Enter' })
  await waitFor(() => expect(chargedCommands()).toHaveLength(1))
  return chargedCommands()[0].operation_id as string
}

it('restores a direct unknown operation and unfinished answer after remount, and only queries the original ID', async () => {
  const first = render(<ConsultationTabBody tabEvents={nativeEvents} sessionId="chat" />)
  const id = await sendNativeQuestion('Original unknown question')
  emitNative({ type: 'accepted', operation_id: id, session_key: 'dt-native' })
  emitNative({ type: 'stream_event', operation_id: id, event: { type: 'content', source: 'chat', stage: '', content: 'Unfinished original answer', timestamp: 2 } })
  act(() => fixture.disconnect?.())
  first.unmount()
  render(<ConsultationTabBody tabEvents={nativeEvents} sessionId="chat" />)
  expect(await screen.findByText('Unfinished original answer')).toBeInTheDocument()
  expect(screen.getByText('Original unknown question', { selector: 'div' })).toBeInTheDocument()
  emitNative({ type: 'ready' })
  const input = screen.getByPlaceholderText('Type a message...')
  expect(input).toBeDisabled()
  fixture.operation.mockResolvedValueOnce({ operation_id: id, status: 'unknown', result: null })
  fireEvent.click(screen.getByRole('button', { name: 'Confirm original result' }))
  await waitFor(() => expect(fixture.operation).toHaveBeenCalledWith(id))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Confirm original result' })).not.toBeDisabled())
  expect(input).toBeDisabled()
  expect(chargedCommands()).toHaveLength(1)
  fixture.operation.mockResolvedValueOnce({ operation_id: id, status: 'complete', result: { kind: 'partner', partner_id: 'frank', session_key: 'dt-native', events: [], terminal: [{ type: 'content', content: 'Confirmed original answer', operation_id: id }, { type: 'done', operation_id: id }] } })
  fireEvent.click(screen.getByRole('button', { name: 'Confirm original result' }))
  expect(await screen.findByText('Confirmed original answer')).toBeInTheDocument()
  await waitFor(() => expect(input).not.toBeDisabled())
  expect(screen.queryByText('Unfinished original answer')).toBeNull()
  expect(chargedCommands()).toHaveLength(1)
  fireEvent.change(input, { target: { value: 'Explicit next question' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  await waitFor(() => expect(chargedCommands()).toHaveLength(2))
  expect(chargedCommands()[1].operation_id).not.toBe(id)
})

it('requires a matching failed terminal and the original failed settlement before an explicit direct retry', async () => {
  render(<ConsultationTabBody tabEvents={nativeEvents} sessionId="chat" />)
  const id = await sendNativeQuestion('Retry this exact draft')
  emitNative({ type: 'accepted', operation_id: id, session_key: 'dt-native' })
  emitNative({ type: 'stream_event', operation_id: id, event: { type: 'content', source: 'chat', stage: '', content: 'Partial before stop', timestamp: 2 } })
  emitNative({ type: 'stopped', operation_id: id })
  const input = screen.getByPlaceholderText('Type a message...')
  const partial = { kind: 'partner', partner_id: 'frank', session_key: 'dt-native', events: [], terminal: [{ type: 'stopped', operation_id: id }], partial_text: 'Partial before stop' }
  fixture.operation.mockResolvedValue({ operation_id: id, status: 'unknown', result: null, partial_result: partial })
  fixture.settlement.mockResolvedValueOnce({ state: 'pending_reconciliation', held_units: '2000000', consumed_units: '1000000', attempts: [] })
  fireEvent.click(screen.getByRole('button', { name: 'Confirm original result' }))
  await waitFor(() => expect(fixture.settlement).toHaveBeenCalledWith(id))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Confirm original result' })).not.toBeDisabled())
  expect(input).toBeDisabled()
  expect(chargedCommands()).toHaveLength(1)
  fixture.settlement.mockResolvedValueOnce({ state: 'failed', held_units: '0', consumed_units: '1000000', attempts: [] })
  fireEvent.click(screen.getByRole('button', { name: 'Confirm original result' }))
  await waitFor(() => expect(input).not.toBeDisabled())
  await waitFor(() => expect(input).toHaveValue('Retry this exact draft'))
  expect(screen.getByText('Partial before stop')).toBeInTheDocument()
  fireEvent.keyDown(input, { key: 'Enter' })
  await waitFor(() => expect(chargedCommands()).toHaveLength(2))
  expect(chargedCommands()[1].operation_id).not.toBe(id)
})

it('keeps a direct pending operation isolated by account and conversation', async () => {
  const first = render(<ConsultationTabBody tabEvents={nativeEvents} sessionId="chat" />)
  const id = await sendNativeQuestion('Private pending question')
  act(() => fixture.disconnect?.())
  first.unmount()
  fixture.userId = 'other-student'
  const other = render(<ConsultationTabBody tabEvents={nativeEvents} sessionId="chat" />)
  await screen.findByText('Earlier answer')
  emitNative({ type: 'ready' })
  await waitFor(() => expect(screen.getByPlaceholderText('Type a message...')).not.toBeDisabled())
  expect(screen.queryByText('Private pending question')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Confirm original result' })).toBeNull()
  expect(fixture.operation).not.toHaveBeenCalled()
  other.unmount()
  fixture.userId = 'student'
  render(<ConsultationTabBody tabEvents={nativeEvents} sessionId="chat" />)
  expect(await screen.findByText('Private pending question', { selector: 'div' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Confirm original result' })).toBeInTheDocument()
  expect(chargedCommands()).toHaveLength(1)
  const saved = JSON.parse(sessionStorage.getItem('dt:partner:operation:student:frank:dt-native')!)
  expect(saved.body.operation_id).toBe(id)
  expect(saved.body.content).toBe('Private pending question')
})

it('reports user input separately from passive draft heartbeats', async () => {
  const events: StreamEvent[] = [{ type: 'progress', source: 'chat', stage: '', content: 'Panel', timestamp: 1,
    metadata: { trace_kind: 'subagent_event', subagent_kind: 'partner_group', partner_group_id: 'group', partner_group_session_key: 'dt-test', partner_group_idle_seconds: 10, partner_group_consultation_status: 'waiting' } }]
  render(<ConsultationTabBody tabEvents={events} sessionId="chat" />)
  await screen.findByText('Initial answer')
  const input = screen.getByRole('textbox')
  fireEvent.change(input, { target: { value: 'Still drafting' } })
  await waitFor(() => expect(fixture.send).toHaveBeenCalledWith(JSON.stringify({ action: 'consultation_activity', session_key: 'dt-test', has_draft: true, active: true })))
  fireEvent.change(input, { target: { value: '' } })
  await waitFor(() => expect(fixture.send).toHaveBeenCalledWith(JSON.stringify({ action: 'consultation_activity', session_key: 'dt-test', has_draft: false, active: true })))
})
