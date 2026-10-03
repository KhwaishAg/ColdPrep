import { Module } from '@nestjs/common';

/**
 * Tasks domain (SRS 3.4).
 *
 * Entities: Task, Board, BoardColumn, TaskLabel
 *
 * Today list and the weekly Kanban board. Built in 2.3.
 *
 * NFR-014: domain logic lives here; every call to an outside service goes
 * through a port in `adapters/`, so a provider can be replaced without the
 * domain noticing.
 */
@Module({
  imports: [],
  controllers: [],
  providers: [],
  exports: [],
})
export class TasksModule {}
