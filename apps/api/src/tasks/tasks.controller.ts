import { Body, Controller, Get, Post } from '@nestjs/common';
import { quickTaskSchema, type QuickTaskInput } from '@coldprep/shared';
import { CurrentUserId } from '../common/decorators/current-user';
import { ZodPipe } from '../common/zod-pipe';
import { TasksService } from './tasks.service';

@Controller('tasks')
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Get()
  list(@CurrentUserId() u: string) {
    return this.tasks.list(u);
  }

  @Post()
  create(@CurrentUserId() u: string, @Body(new ZodPipe(quickTaskSchema)) b: QuickTaskInput) {
    return this.tasks.create(u, b);
  }
}
