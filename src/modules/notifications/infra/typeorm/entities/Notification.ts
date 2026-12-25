import {
    Entity,
    Column,
    PrimaryGeneratedColumn,
    CreateDateColumn,
    UpdateDateColumn,
    Index,
} from 'typeorm';

@Entity('notifications')
@Index('NotificationUnreadByRecipient', ['recipient_id', 'created_at'], { where: '"read" = false' })
@Index('NotificationByRecipient', ['recipient_id'])
@Index('NotificationByAuthor', ['author_id'])
class Notification {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column()
    content: string;

    @Column('uuid')
    recipient_id: string;

    // De quem é o nome no texto: a exclusão da conta apaga os avisos dela. Nulo nos avisos sem nome.
    @Column('uuid', { nullable: true })
    author_id: string | null;

    @Column({ default: false })
    read: boolean;

    @CreateDateColumn()
    created_at: Date;

    @UpdateDateColumn()
    updated_at: Date;
}

export default Notification;
