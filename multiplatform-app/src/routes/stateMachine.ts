// src/stateMachine.ts

import type { TrackedLandmarks } from "./poses";
// Define all possible states for our application
export enum AppState {
  WAITING_FOR_START_SIGNAL = "WAITING_FOR_START_SIGNAL", // New start state
  IDLE = "IDLE", // Waiting for the user to get into pose
  DETECTING_PLANK = "DETECTING_PLANK",
  PLANK_CORRECT = "PLANK_CORRECT",
  // PLANK_ERROR_GENERAL = "PLANK_ERROR_GENERAL",
  WORKOUT_COMPLETE = "WORKOUT_COMPLETE",
  PLANK_ERROR_BACK_HIGH = "PLANK_ERROR_BACK_HIGH",
  PLANK_ERROR_BACK_LOW = "PLANK_ERROR_BACK_LOW",
  // PLANK_ERROR_ARMS_FORWARD = "PLANK_ERROR_ARMS_FORWARD",
  // PLANK_ERROR_ARMS_BACKWARD = "PLANK_ERROR_ARMS_BACKWARD",
}

// The "context" that our state machine will use to make decisions.
export interface StateContext {
  landmarks: TrackedLandmarks;
  angles: { [key: string]: number };
  isStartSignalHeld: boolean; // New property for the start signal
  isCountdownComplete: boolean;
  actions: {
    speak: (text: string) => void;
    sendSignal: (colorCode: 1 | 3) => void;
    startTimer: () => void;
    pauseTimer: () => void;
    resetWorkout: () => void;
  };
}

// A function that returns true if a transition to a new state should occur
type Condition = (context: StateContext) => boolean;

// Defines a transition to another state
interface Transition {
  to: AppState;
  condition: Condition;
}

// Defines all the properties of a single state
interface StateDefinition {
  onEnter?: (context: StateContext) => void;
  onExit?: (context: StateContext) => void; // onExit-Aktion hinzugefügt
  transitions: Transition[];
}

// --- Define the conditions for our transitions ---
const isCountdownComplete: Condition = ({ isCountdownComplete }) =>
  isCountdownComplete;
const hasStartSignal: Condition = ({ isStartSignalHeld }) => isStartSignalHeld;

const isPlankPosition: Condition = ({ landmarks }) =>
  landmarks.rWrist?.y > landmarks.rKnee?.y &&
  landmarks.lWrist?.y > landmarks.lKnee?.y;

const isNotInPlankPosition: Condition = (context) => !isPlankPosition(context);

const isPlankFormCorrect: Condition = ({ angles }) =>
  angles.angle_planck_r >= 160 &&
  angles.angle_planck_r <= 190 &&
  angles.angle_planck_l >= 160 &&
  angles.angle_planck_l <= 190 &&
  angles.angle_armpit_r >= 40 &&
  angles.angle_armpit_r <= 90 &&
  angles.angle_armpit_l >= 40 &&
  angles.angle_armpit_l <= 90;

const isBackTooHigh: Condition = ({ angles }) =>
  angles.angle_planck_r < 160 && angles.angle_planck_l < 160;
const isBackTooLow: Condition = ({ angles }) =>
  (angles.angle_planck_r > 190 && angles.angle_planck_l > 190) ||
  angles.angle_armpit_r < 40 ||
  angles.angle_armpit_l < 40;

// --- The State Machine Definition ---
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
      // { to: AppState.PLANK_ERROR_GENERAL, condition: isPlankPosition },
      { to: AppState.PLANK_CORRECT, condition: isPlankFormCorrect },
      { to: AppState.IDLE, condition: isNotInPlankPosition },
    ],
  },
  [AppState.PLANK_CORRECT]: {
    onEnter: ({ actions }) => {
      actions.speak("Haltung gut. Timer startet.");
      actions.sendSignal(1);
      actions.startTimer(); // Timer starten oder fortsetzen
    },
    onExit: ({ actions }) => {
      actions.pauseTimer(); // Timer pausieren beim Verlassen des Zustands
    },
    transitions: [
      { to: AppState.WORKOUT_COMPLETE, condition: isCountdownComplete },
      {
        to: AppState.DETECTING_PLANK,
        condition: (context) => !isPlankFormCorrect(context),
      },
    ],
  },

  [AppState.WORKOUT_COMPLETE]: {
    onEnter: ({ actions }) => {
      actions.speak("Workout abgeschlossen. Super!");
      actions.resetWorkout();
    },
    transitions: [
      // Dieser Zustand führt sofort einen Reset durch
    ],
  },

  [AppState.PLANK_ERROR_BACK_HIGH]: {
    onEnter: ({ actions }) => {
      actions.speak("Rücken zu hoch.");
      actions.sendSignal(3); // Red
    },
    transitions: [
      {
        to: AppState.DETECTING_PLANK,
        condition: (context) => !isBackTooHigh(context),
      },
    ],
  },
  [AppState.PLANK_ERROR_BACK_LOW]: {
    onEnter: ({ actions }) => {
      actions.speak("Rücken zu niedrig.");
      actions.sendSignal(3); // Red
    },
    transitions: [
      {
        to: AppState.DETECTING_PLANK,
        condition: (context) => !isBackTooLow(context),
      },
    ],
  },
};

// Define the starting state of the application
export const initialState: AppState = AppState.WAITING_FOR_START_SIGNAL;
