import { IsBoolean } from 'class-validator';

export class UpdateQuietLocationsDto {
  @IsBoolean()
  public favorites!: boolean;

  @IsBoolean()
  public home!: boolean;

  @IsBoolean()
  public includeBreakIn!: boolean;

  @IsBoolean()
  public work!: boolean;
}
