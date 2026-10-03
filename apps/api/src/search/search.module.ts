import { Module } from '@nestjs/common';
import { SearchController } from './search.controller';
import { SearchService } from './search.service';

/** Cross-domain read for the command palette (UI §8). Owns no entities. */
@Module({ controllers: [SearchController], providers: [SearchService] })
export class SearchModule {}
