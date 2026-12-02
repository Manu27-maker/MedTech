import { newId } from './util.js';

const state = {
    members: [],
    currentPatientId: null
};

export function getState() {
    return state;
}

export function setMembers(list) {
    state.members = Array.isArray(list) ? list : [];
    if (state.currentPatientId && !state.members.some((m) => m.patientId === state.currentPatientId)) {
        state.currentPatientId = null;
    }
    return state.members;
}

export function getMembers() {
    return state.members;
}

export function setCurrentPatientId(id) {
    state.currentPatientId = id || null;
}

export function getCurrentPatientId() {
    return state.currentPatientId;
}

export function getCurrentMember() {
    if (!state.currentPatientId) return null;
    return state.members.find((m) => m.patientId === state.currentPatientId) || null;
}

export function ensurePatientId(member) {
    if (!member.patientId) member.patientId = newId('pt');
    return member.patientId;
}
