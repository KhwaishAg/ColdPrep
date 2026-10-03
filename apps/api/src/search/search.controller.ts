import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUserId } from '../common/decorators/current-user';
import { SearchService } from './search.service';

@Controller('search')
export class SearchController {
  constructor(private readonly search: SearchService) {}

  @Get()
  find(@CurrentUserId() u: string, @Query('q') q = '') {
    return this.search.search(u, typeof q === 'string' ? q : '');
  }
}
