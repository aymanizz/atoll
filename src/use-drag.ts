import { useEffect, useRef, type RefObject } from 'react';
import {
  closestCenter,
  KeyboardSensor,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useSensor,
  useSensors,
  type CollisionDetection,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';

/** Dragging by mouse, touch and keyboard, without getting in the way of clicks and scrolling. */
export function useDragSensors() {
  return useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
}

/** What is under the pointer counts, because items differ in size. Keys have no pointer. */
export const collisions: CollisionDetection = args => {
  const under = pointerWithin(args);
  return under.length > 0 || args.pointerCoordinates ? under : closestCenter(args);
};

// Nothing moves until an item is dropped, because items of different sizes would keep trading places.
export const stayInPlace = () => null;

/** The item in a list with this ID, as its data-item. */
export const findItem = (list: HTMLElement, id: string) =>
  [...list.children].find(child => (child as HTMLElement).dataset.item === id);

/** Keeps the focus on a button that moved its item, which loses it when the list is put in order. */
export function useKeptFocus(list: RefObject<HTMLElement | null>) {
  const pressed = useRef<{ id: string; control: string }>(null);
  useEffect(() => {
    if (!pressed.current) return;
    const { id, control } = pressed.current;
    pressed.current = null;
    const item = findItem(list.current!, id);
    // At the end of the list the button is off, so the focus goes to one that still works.
    const button = item?.querySelector<HTMLButtonElement>(`[data-control="${control}"]:not(:disabled)`);
    (button ?? item?.querySelector<HTMLButtonElement>('[data-control]:not(:disabled)'))?.focus();
  });
  return (id: string, by: -1 | 1) => {
    pressed.current = { id, control: by < 0 ? 'earlier' : 'later' };
  };
}
