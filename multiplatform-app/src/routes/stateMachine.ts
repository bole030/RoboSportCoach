// src/stateMachine.ts

import type { TrackedLandmarks } from "./poses";

// Definiere alle möglichen Zustände der Anwendung.
export enum AppState {
  WAITING_FOR_START_SIGNAL = "WAITING_FOR_START_SIGNAL",
  IDLE = "IDLE",
  DETECTING_PLANK = "DETECTING_PLANK",
  PLANK_CORRECT = "PLANK_CORRECT",
  WORKOUT_COMPLETE = "WORKOUT_COMPLETE",
  PLANK_ERROR_GENERAL = "PLANK_ERROR_GENERAL",
  PLANK_ERROR_BACK_HIGH = "PLANK_ERROR_BACK_HIGH",
  PLANK_ERROR_BACK_LOW = "PLANK_ERROR_BACK_LOW",
  PLANK_ERROR_ARMS_BACKWARD = "PLANK_ERROR_ARMS_BACKWARD",
}

// Definiert alle Echtzeit-Daten und Aktionen.
export interface StateContext {
  landmarks: TrackedLandmarks;
  angles: { [key: string]: number };
  isStartSignalHeld: boolean;
  isCountdownComplete: boolean;
  actions: {
    speak: (text: string, isReminder?: boolean) => void;
    sendSignal: (colorCode: 1 | 3) => void;
    startTimer: () => void;
    pauseTimer: () => void;
    resetWorkout: () => void;
  };
}

type Condition = (context: StateContext) => boolean;
interface Transition {
  to: AppState;
  condition: Condition;
}
interface StateDefinition {
  onEnter?: (context: StateContext) => void;
  onExit?: (context: StateContext) => void;
  onStay?: (context: StateContext) => void; // NEU: Hook für verzögertes Feedback
  transitions: Transition[];
}

// --- Saubere, spezifische Bedingungen für Zustandsübergänge ---
const isCountdownComplete: Condition = ({ isCountdownComplete }) =>
  isCountdownComplete;
const hasStartSignal: Condition = ({ isStartSignalHeld }) => isStartSignalHeld;
const isPlankPosition: Condition = ({ landmarks }) =>
  landmarks.rWrist?.y > landmarks.rKnee?.y &&
  landmarks.lWrist?.y > landmarks.lKnee?.y;
const isPlankFormCorrect: Condition = ({ angles }) =>
  angles.angle_planck_r >= 160 &&
  angles.angle_planck_r <= 190 &&
  angles.angle_planck_l >= 160 &&
  angles.angle_planck_l <= 190 &&
  angles.angle_armpit_r >= 40 &&
  angles.angle_armpit_r <= 90;
const isBackTooHigh: Condition = ({ angles }) =>
  angles.angle_planck_r < 160 || angles.angle_planck_l < 160;
const isBackTooLow: Condition = ({ angles }) =>
  angles.angle_planck_r > 190 || angles.angle_planck_l > 190;
const areArmsTooFarBackward: Condition = ({ angles }) =>
  angles.angle_armpit_r < 40 || angles.angle_armpit_l < 40;

// --- Die Zustandsmaschine ---
export const stateMachine: Record<AppState, StateDefinition> = {
  [AppState.WAITING_FOR_START_SIGNAL]: {
    onEnter: ({ actions }) =>
      actions.speak("Für 3 Sekunden Daumen hoch zum starten."),
    transitions: [{ to: AppState.IDLE, condition: hasStartSignal }],
  },
  [AppState.IDLE]: {
    onEnter: ({ actions }) =>
      actions.speak("Bitte begib dich in die Plank-Position."),
    transitions: [{ to: AppState.DETECTING_PLANK, condition: isPlankPosition }],
  },
  [AppState.DETECTING_PLANK]: {
    transitions: [
      { to: AppState.PLANK_ERROR_BACK_LOW, condition: isBackTooLow },
      { to: AppState.PLANK_ERROR_BACK_HIGH, condition: isBackTooHigh },
      {
        to: AppState.PLANK_ERROR_ARMS_BACKWARD,
        condition: areArmsTooFarBackward,
      },
      { to: AppState.PLANK_CORRECT, condition: isPlankFormCorrect },
      { to: AppState.PLANK_ERROR_GENERAL, condition: isPlankPosition },
      { to: AppState.IDLE, condition: () => true },
    ],
  },
  [AppState.PLANK_CORRECT]: {
    onEnter: ({ actions }) => {
      actions.speak("Haltung gut. Timer startet.");
      actions.sendSignal(1);
      actions.startTimer();
    },
    onExit: ({ actions }) => actions.pauseTimer(),
    transitions: [
      { to: AppState.WORKOUT_COMPLETE, condition: isCountdownComplete },
      {
        to: AppState.DETECTING_PLANK,
        condition: (context) => !isPlankFormCorrect(context),
      },
    ],
  },
  [AppState.PLANK_ERROR_BACK_HIGH]: {
    onEnter: ({ actions }) => actions.speak("Rücken zu hoch."),
    onStay: ({ actions }) =>
      actions.speak("Rücken ist immer noch zu hoch.", true),
    transitions: [
      {
        to: AppState.DETECTING_PLANK,
        condition: (context) => !isBackTooHigh(context),
      },
    ],
  },
  [AppState.PLANK_ERROR_BACK_LOW]: {
    onEnter: ({ actions }) => actions.speak("Rücken zu niedrig."),
    onStay: ({ actions }) =>
      actions.speak("Rücken ist immer noch zu niedrig.", true),
    transitions: [
      {
        to: AppState.DETECTING_PLANK,
        condition: (context) => !isBackTooLow(context),
      },
    ],
  },
  [AppState.PLANK_ERROR_ARMS_BACKWARD]: {
    onEnter: ({ actions }) => actions.speak("Arme zu weit hinten."),
    onStay: ({ actions }) =>
      actions.speak("Arme sind immer noch zu weit hinten.", true),
    transitions: [
      {
        to: AppState.DETECTING_PLANK,
        condition: (context) => !areArmsTooFarBackward(context),
      },
    ],
  },
  [AppState.PLANK_ERROR_GENERAL]: {
    onEnter: ({ actions }) =>
      actions.speak("Haltung korrigieren. Timer pausiert."),
    onStay: ({ actions }) => actions.speak("Bitte Haltung korrigieren.", true),
    transitions: [
      { to: AppState.DETECTING_PLANK, condition: isPlankPosition },
      { to: AppState.IDLE, condition: () => true },
    ],
  },
  [AppState.WORKOUT_COMPLETE]: {
    onEnter: ({ actions }) => {
      actions.speak("Workout abgeschlossen. Super!");
      actions.resetWorkout();
    },
    transitions: [],
  },
};

export const initialState: AppState = AppState.WAITING_FOR_START_SIGNAL;
