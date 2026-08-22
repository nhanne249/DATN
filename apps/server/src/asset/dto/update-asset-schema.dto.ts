import { PartialType } from '@nestjs/swagger';
import { CreateAssetSchemaDto } from './create-asset-schema.dto';

export class UpdateAssetSchemaDto extends PartialType(CreateAssetSchemaDto) {}
