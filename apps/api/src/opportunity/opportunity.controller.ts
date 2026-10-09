import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import {
  companySchema,
  contactSchema,
  opportunitySchema,
  type CompanyInput,
  type ContactInput,
  type OpportunityInput,
} from '@coldprep/shared';
import { CurrentUserId } from '../common/decorators/current-user';
import { ZodPipe } from '../common/zod-pipe';
import { OpportunityService } from './opportunity.service';

/** Companies, contacts and opportunities. The user id always comes from the session (NFR-007). */
@Controller()
export class OpportunityController {
  constructor(private readonly service: OpportunityService) {}

  @Get('companies')
  companies(@CurrentUserId() u: string, @Query('search') search?: string) {
    return this.service.listCompanies(u, search);
  }

  @Get('companies/:id')
  company(@CurrentUserId() u: string, @Param('id') id: string) {
    return this.service.getCompany(u, id);
  }

  @Post('companies')
  createCompany(@CurrentUserId() u: string, @Body(new ZodPipe(companySchema)) b: CompanyInput) {
    return this.service.createCompany(u, b);
  }

  @Put('companies/:id')
  updateCompany(
    @CurrentUserId() u: string,
    @Param('id') id: string,
    @Body(new ZodPipe(companySchema)) b: CompanyInput,
  ) {
    return this.service.updateCompany(u, id, b);
  }

  @Delete('companies/:id')
  @HttpCode(204)
  deleteCompany(
    @CurrentUserId() u: string,
    @Param('id') id: string,
    @Query('withHistory') withHistory?: string,
  ) {
    return this.service.deleteCompany(u, id, withHistory === 'true');
  }

  @Get('contacts')
  contacts(@CurrentUserId() u: string) {
    return this.service.listContacts(u);
  }

  @Post('companies/:id/contacts')
  addContact(
    @CurrentUserId() u: string,
    @Param('id') id: string,
    @Body(new ZodPipe(contactSchema)) b: ContactInput,
  ) {
    return this.service.addContact(u, id, b);
  }

  @Put('contacts/:id')
  updateContact(
    @CurrentUserId() u: string,
    @Param('id') id: string,
    @Body(new ZodPipe(contactSchema)) b: ContactInput,
  ) {
    return this.service.updateContact(u, id, b);
  }

  @Delete('contacts/:id')
  @HttpCode(204)
  deleteContact(@CurrentUserId() u: string, @Param('id') id: string) {
    return this.service.deleteContact(u, id);
  }

  @Get('opportunities')
  opportunities(@CurrentUserId() u: string) {
    return this.service.listOpportunities(u);
  }

  @Post('opportunities')
  createOpportunity(
    @CurrentUserId() u: string,
    @Body(new ZodPipe(opportunitySchema)) b: OpportunityInput,
  ) {
    return this.service.createOpportunity(u, b);
  }

  @Put('opportunities/:id')
  updateOpportunity(
    @CurrentUserId() u: string,
    @Param('id') id: string,
    @Body(new ZodPipe(opportunitySchema)) b: OpportunityInput,
  ) {
    return this.service.updateOpportunity(u, id, b);
  }

  @Delete('opportunities/:id')
  @HttpCode(204)
  deleteOpportunity(@CurrentUserId() u: string, @Param('id') id: string) {
    return this.service.deleteOpportunity(u, id);
  }
}
