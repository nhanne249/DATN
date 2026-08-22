export interface AssetAttribute {
  key: string;
  label: string;
  type: 'text' | 'number' | 'textarea' | 'select';
  required: boolean;
  suggestions: string[];
}

export interface AssetSchema {
  id: string;
  propertyId: string;
  name: string;
  description?: string;
  attributes: AssetAttribute[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RoomAsset {
  id: string;
  propertyId: string;
  roomId: string;
  schemaId: string;
  name: string;
  quantity: number;
  imageUrl?: string;
  attributeValues: Record<string, any>;
  schema?: AssetSchema;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAssetSchemaPayload {
  propertyId: string;
  name: string;
  description?: string;
  attributes: AssetAttribute[];
  isActive?: boolean;
}

export interface UpdateAssetSchemaPayload extends Partial<CreateAssetSchemaPayload> {}

export interface CreateRoomAssetPayload {
  propertyId: string;
  roomId: string;
  schemaId: string;
  name: string;
  quantity?: number;
  imageUrl?: string;
  attributeValues?: Record<string, any>;
}

export interface UpdateRoomAssetPayload extends Partial<CreateRoomAssetPayload> {}
