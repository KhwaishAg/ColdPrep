import { Module } from '@nestjs/common';
import { TasksController } from './tasks.controller';
import { TasksService } from './tasks.service';

/**
 * Tasks domain (SRS 3.4): the Today list and the weekly Kanban board (2.3). Step
 * 1.4 adds quick-add only.
 */
@Module({
  controllers: [TasksController],
  providers: [TasksService],
  exports: [TasksService],
})
export class TasksModule {}
