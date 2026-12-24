import {
    Entity,
    Column,
    PrimaryGeneratedColumn,
    CreateDateColumn,
    UpdateDateColumn,
    Unique,
} from 'typeorm';

@Entity('closed_days')
@Unique('UniqueClosedDayProviderDay', ['providerId', 'day'])
class ClosedDay {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'provider_id', type: 'uuid' })
    providerId: string;

    // "yyyy-MM-dd" no fuso do negócio.
    @Column('date')
    day: string;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updateAt: Date;
}

export default ClosedDay;
