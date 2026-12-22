import type { Choice } from '../types';

interface ChoiceIconProps {
  choice: Choice;
  size?: number;
}

const CHOICE_COLORS: Record<Choice, string> = {
  rock: '#cbd5e1',
  paper: '#38bdf8',
  scissors: '#fbbf24',
  bomb: '#f87171',
};

export function ChoiceIcon({ choice, size = 20 }: ChoiceIconProps) {
  const color = CHOICE_COLORS[choice];

  if (choice === 'rock') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        style={{ color, flexShrink: 0 }}
      >
        <path
          d="M7.5 4.5L15 3.5L20.5 8.5L19.5 16.5L13 20.5L5.5 18.5L3.5 11.5L7.5 4.5Z"
          fill="currentColor"
          fillOpacity="0.18"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path
          d="M7.5 4.5L11 10.5L19.5 16.5M11 10.5L15 3.5M11 10.5L3.5 11.5"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (choice === 'paper') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        style={{ color, flexShrink: 0 }}
      >
        <path
          d="M6 3.5H14.5L18.5 7.5V20.5H6V3.5Z"
          fill="currentColor"
          fillOpacity="0.18"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path
          d="M14.5 3.5V7.5H18.5"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path
          d="M9 11.5H15.5M9 15H15.5"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (choice === 'scissors') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        style={{ color, flexShrink: 0 }}
      >
        <circle
          cx="6.5"
          cy="17.5"
          r="2.8"
          fill="currentColor"
          fillOpacity="0.18"
          stroke="currentColor"
          strokeWidth="1.8"
        />
        <circle
          cx="17.5"
          cy="17.5"
          r="2.8"
          fill="currentColor"
          fillOpacity="0.18"
          stroke="currentColor"
          strokeWidth="1.8"
        />
        <path
          d="M8.5 15.5L17.5 4.5M15.5 15.5L6.5 4.5"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ color, flexShrink: 0 }}
    >
      <circle
        cx="11"
        cy="14"
        r="6.5"
        fill="currentColor"
        fillOpacity="0.2"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <path
        d="M14.5 8.5L16.5 6.5M16.5 6.5C17.5 5.5 19 5.5 20 6.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M19.5 3.5V4.8M21.5 5.5H20.2M18 4.5L17.2 3.7"
        stroke="#fbbf24"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M8.2 12.2C8.7 11 9.8 10.2 11 10"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
