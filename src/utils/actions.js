import { L } from './staffText'

// Plain words for the activity log.
const NAMES = {
  'ticket:take': 'Ticket taken', 'ticket:call': 'Patient called', 'ticket:recall': 'Called again', 'ticket:skip': 'Skipped', 'ticket:complete': 'Finished',
  'ticket:hold': 'Put on hold', 'ticket:unhold': 'Back from hold', 'ticket:restore': 'Brought back', 'ticket:transfer': 'Visit type changed', 'ticket:transferToRoom': 'Moved to another room',
  'counter:join': 'Joined a room', 'counter:leave': 'Left a room', 'counter:open': 'Counter open', 'counter:closed': 'Counter closed', 'counter:auto-closed': 'Closed after inactivity',
  'counter:rename': 'Counter renamed', 'counter:add': 'Counter added', 'counter:delete': 'Counter deleted', 'announcement:add': 'Message added', 'announcement:remove': 'Message removed',
  'category:add': 'Visit type added', 'category:remove': 'Visit type deleted', 'branch:add': 'Branch added', 'branch:switch': 'Branch changed', 'branch:remove': 'Branch deleted',
  'webhook:add': 'Connection added', 'webhook:remove': 'Connection deleted', 'settings:update': 'Settings changed', 'admin:reset': 'Queue cleared', 'admin:auto-reset': 'Daily reset',
  'admin:export': 'List downloaded', login: 'Signed in', 'login:failed': 'Wrong password', logout: 'Signed out', 'license:activated': 'License activated', 'license:deactivated': 'License removed',
}

export function actionName(action) {
  if (NAMES[action]) return L(NAMES[action])
  const stage = action.match(/^ticket:advance → (.+)$/)
  return stage ? L('Sent to {name}', { name: stage[1] }) : action
}
