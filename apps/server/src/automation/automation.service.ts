import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EmailTemplate } from './entities/email-template.entity';
import { AutomationFlow } from './entities/automation-flow.entity';
import {
  CreateEmailTemplateDto,
  UpdateEmailTemplateDto,
  CreateAutomationFlowDto,
  UpdateAutomationFlowDto,
} from './dto/automation.dto';

const scopedWhere = (id: string, propertyId?: string) =>
  propertyId ? { id, propertyId } : { id };

const assignDefined = <T extends object>(target: T, source: Partial<T>) => {
  for (const [key, value] of Object.entries(source)) {
    if (value !== undefined) {
      (target as Record<string, unknown>)[key] = value;
    }
  }
};

@Injectable()
export class AutomationService {
  constructor(
    @InjectRepository(EmailTemplate)
    private readonly templateRepo: Repository<EmailTemplate>,
    @InjectRepository(AutomationFlow)
    private readonly flowRepo: Repository<AutomationFlow>,
  ) {}

  // ===== TEMPLATES =====
  findAllTemplates(propertyId: string) {
    return this.templateRepo.find({ where: { propertyId } });
  }

  createTemplate(dto: CreateEmailTemplateDto) {
    const template = this.templateRepo.create(dto);
    return this.templateRepo.save(template);
  }

  async updateTemplate(
    id: string,
    dto: UpdateEmailTemplateDto,
    propertyId?: string,
  ) {
    const template = await this.templateRepo.findOne({
      where: scopedWhere(id, propertyId),
    });
    if (!template) {
      throw new NotFoundException('Email template not found');
    }
    assignDefined(template, dto);
    return this.templateRepo.save(template);
  }

  async deleteTemplate(id: string, propertyId?: string) {
    const template = await this.templateRepo.findOne({
      where: scopedWhere(id, propertyId),
    });
    if (!template) {
      throw new NotFoundException('Email template not found');
    }
    await this.templateRepo.remove(template);
    return { success: true };
  }

  // ===== FLOWS =====
  findAllFlows(propertyId: string) {
    return this.flowRepo.find({ where: { propertyId } });
  }

  createFlow(dto: CreateAutomationFlowDto) {
    const flow = this.flowRepo.create(dto);
    return this.flowRepo.save(flow);
  }

  async updateFlow(
    id: string,
    dto: UpdateAutomationFlowDto,
    propertyId?: string,
  ) {
    const flow = await this.flowRepo.findOne({
      where: scopedWhere(id, propertyId),
    });
    if (!flow) {
      throw new NotFoundException('Automation flow not found');
    }
    assignDefined(flow, dto);
    return this.flowRepo.save(flow);
  }

  async deleteFlow(id: string, propertyId?: string) {
    const flow = await this.flowRepo.findOne({
      where: scopedWhere(id, propertyId),
    });
    if (!flow) {
      throw new NotFoundException('Automation flow not found');
    }
    await this.flowRepo.remove(flow);
    return { success: true };
  }

  async triggerFlows(event: string, propertyId: string, context: any) {
    const flows = await this.flowRepo.find({
      where: { triggerEvent: event, propertyId, isActive: true },
    });

    for (const flow of flows) {
      // Implement flow logic execution here
      console.log(`Triggering flow ${flow.name} for event ${event}`);
    }
  }
}
