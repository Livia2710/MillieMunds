import type { MapSceneOption, PublicDoor, PublicObject } from "@/lib/types/exploration";

export type CharacterChoice = {
  id: string;
  name: string;
  image?: string | null;
  portraitImage?: string | null;
  capacity: number;
  used: number;
  items: { id: string; name: string }[];
};

export type FoundObject = Omit<PublicObject, "type"> & {
  type: string;
  description?: string;
  options?: MapSceneOption[];
  itemName?: string;
  preview?: boolean;
  objectId?: string;
  choiceText?: string;
  chosenOptionId?: string;
  mapId?: string;
  roomId?: string;
  ritualSymbol?: string;
  teacherCharacterId?: string;
  teacherName?: string;
  correctOptionId?: string;
  favorReward?: number;
  answers?: Record<
    string,
    { correct: boolean; selectedOptionId: string; gainedFavor?: boolean }
  >;
};

export type Room = {
  id: string;
  name: string;
  floorName: string;
  background: string | null;
  objects: PublicObject[];
};

export type Snapshot = {
  map: { id: string; name: string } | null;
  room: Room | null;
  doors: PublicDoor[];
  notice: string | null;
  characters: CharacterChoice[];
  masterPreview: boolean;
  previewMaps: {
    id: string;
    name: string;
    rooms: { id: string; name: string; floorName: string }[];
  }[];
  activeInteraction: FoundObject | null;
};

export type RoomChoice = {
  id: string;
  mapId: string;
  roomId: string;
  title: string;
  description: string;
  options: Array<{ id: string; label: string; targetRoomId: string }>;
};

export type Replacement = {
  object: PublicObject;
  items: { id: string; name: string }[];
  capacity: number;
  used: number;
};
