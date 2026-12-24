import {
    Entity,
    Column,
    PrimaryGeneratedColumn,
    CreateDateColumn,
    UpdateDateColumn,
    ManyToOne,
    JoinColumn,
    Unique,
} from 'typeorm';
import User from '../../../../users/infra/typeorm/entities/User';

export const UNIQUE_PROVIDER_DATE = 'UniqueAppointmentProviderDate';
export const UNIQUE_USER_DATE = 'UniqueAppointmentUserDate';

@Entity('appointments')
@Unique(UNIQUE_PROVIDER_DATE, ['providerId', 'date'])
@Unique(UNIQUE_USER_DATE, ['userId', 'date'])
class Appointment {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'provider_id' })
    providerId: string;

    @ManyToOne(() => User)
    @JoinColumn({ name: 'provider_id' })
    provider: User;

    @Column({ name: 'user_id' })
    userId: string;

    @ManyToOne(() => User)
    @JoinColumn({ name: 'user_id' })
    user: User;

    @Column('timestamp with time zone')
    date: Date;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updateAt: Date;
}

export default Appointment;
